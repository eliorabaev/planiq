import { createGoogle } from "@ai-sdk/google"
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  Output,
  validateUIMessages,
} from "ai"
import { z } from "zod"

import { DISCOVERY_PROMPT } from "@/lib/discovery-prompt"
import { detectDiscoveryProfile } from "@/lib/domain-profiles"
import { logEvent } from "@/lib/logger"
import {
  CHAT_UNAVAILABLE_MESSAGE,
  GEMINI_MODEL,
  getChatModels,
  isModelAllowed,
} from "@/lib/models"
import { buildCanonicalProjectBrief } from "@/lib/project-brief"
import {
  applyDiscoveryTurn,
  discoveryTurnSchema,
  localProjectDecisionsSchema,
  replayProjectSession,
} from "@/lib/project-state"
import { getTools, type ChatUIMessage } from "@/tools"
import { buildFallbackQuestion, focusedQuestionSchema } from "@/tools/ask_user"

export const maxDuration = 30

const replyError = "לא הצלחנו לקבל תשובה. נסו שוב."
const wrapUp =
  "אפשר לעיין בטיוטה, להוסיף פרטים או לחזור לשאלה פתוחה. ייתכן שנותרו דרישות שטרם ביררנו."
const recentAnswerLimit = 3
const answerLengthLimit = 2400

// Keep the provider schema simple. The application validates limits and evidence.
const discoveryDecisionWireSchema = z.object({
  ref: z.string(),
  topic: z.string(),
  label: z.string(),
  kind: z.enum(["gap", "conflict"]),
})

const discoveryQuestionWireSchema = z.object({
  issueId: z.string().optional(),
  decisionRef: z.string().optional(),
  topic: z.string().optional(),
  topicLabel: z.string().optional(),
  question: z.string(),
  choices: z.array(z.string()),
  revisitQuote: z.string().optional(),
})

const discoveryWireSchema = z.object({
  facts: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      quote: z.string(),
      kind: z.enum(["stated", "interpretation"]),
    })
  ),
  changes: z.array(
    z.object({
      itemId: z.string(),
      label: z.string().optional(),
      value: z.string(),
      quote: z.string(),
      priorQuote: z.string().optional(),
    })
  ),
  decisions: z.array(discoveryDecisionWireSchema),
  resolvedIssues: z.array(
    z.object({
      issueId: z.string(),
      quote: z.string(),
    })
  ),
  nextQuestion: discoveryQuestionWireSchema.nullable(),
  alternativeQuestion: discoveryQuestionWireSchema.nullable().optional(),
})

function promptContext(
  messages: ChatUIMessage[],
  session: ReturnType<typeof replayProjectSession>
) {
  const description =
    session.sources.find((source) => source.type === "user-text")?.text ?? ""
  const latest = session.sources.at(-1)
  const recent = session.sources.slice(-recentAnswerLimit).map((source) => {
    const question =
      source.type === "questionnaire-answer"
        ? messages
            .find(({ id }) => id === source.messageId)
            ?.parts.find(
              (part) =>
                part.type === "tool-ask_user" &&
                part.toolCallId === source.toolCallId
            )
        : undefined
    const questionText =
      question?.type === "tool-ask_user" &&
      source.type === "questionnaire-answer" &&
      "input" in question
        ? question.input?.questions?.[source.answerIndex]?.question
        : undefined
    return {
      question: questionText,
      answer: source.text.slice(0, answerLengthLimit),
    }
  })
  const lastDecision = session.state.journal.findLast(
    ({ operation }) => operation.type !== "propose"
  )?.operation
  const reopened =
    lastDecision?.type === "set-issue-status" && lastDecision.status === "open"
      ? session.state.issues.find(
          ({ id, status }) => id === lastDecision.issueId && status === "open"
        )
      : undefined
  const issueStatus = (issue: { kind: string; status: string }) =>
    issue.kind === "conflict" && issue.status === "open"
      ? "conflicting"
      : issue.status
  const openIssues = session.state.issues
    .filter(({ status }) => status === "open")
    .map(({ id, topic, kind, status, description }) => ({
      id,
      topic,
      kind,
      status: issueStatus({ kind, status }),
      description,
    }))
  const exploredTopics = session.state.issues
    .filter(({ status }) => status !== "open" && status !== "invalidated")
    .slice(-12)
    .map(({ id, topic, kind, status, description, answer }) => ({
      id,
      topic,
      kind,
      status: issueStatus({ kind, status }),
      description,
      ...(answer ? { answer: answer.value } : {}),
    }))
  return {
    project:
      latest?.text === description
        ? undefined
        : description.slice(0, answerLengthLimit),
    openIssues,
    exploredTopics,
    previousAnswers: recent.slice(0, -1),
    latestAnswer: recent.at(-1),
    currentFacts: session.state.items
      .filter(({ status }) => status !== "invalidated")
      .map(({ id, label, value, status, basis }) => ({
        id,
        label,
        value,
        status,
        basis,
      })),
    reopened: reopened
      ? { id: reopened.id, description: reopened.description }
      : undefined,
  }
}

export async function POST(req: Request) {
  let body: { model?: unknown; messages?: unknown; projectDecisions?: unknown }
  try {
    const parsed: unknown = await req.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 })
    }
    body = parsed
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim()
  const production = process.env.NODE_ENV === "production"
  const modelId =
    typeof body.model === "string"
      ? body.model
      : production
        ? GEMINI_MODEL.id
        : getChatModels(Boolean(geminiApiKey), false)[0].id

  if (!isModelAllowed(modelId, production)) {
    return Response.json(
      { error: `Model ${modelId} is not available.` },
      { status: 400 }
    )
  }
  const usesGemini = modelId === GEMINI_MODEL.id
  if (usesGemini && !geminiApiKey) {
    return Response.json({ error: CHAT_UNAVAILABLE_MESSAGE }, { status: 503 })
  }

  let messages: ChatUIMessage[]
  try {
    messages = await validateUIMessages<ChatUIMessage>({
      messages: body.messages,
      tools: getTools(modelId),
    })
    if (!messages.length || messages.some(({ role }) => role === "system")) {
      return Response.json({ error: "Invalid messages." }, { status: 400 })
    }
  } catch {
    return Response.json({ error: "Invalid messages." }, { status: 400 })
  }

  const decisions = localProjectDecisionsSchema.safeParse(
    body.projectDecisions === undefined ? [] : body.projectDecisions
  )
  if (!decisions.success) {
    return Response.json(
      { error: "Invalid project decisions." },
      { status: 400 }
    )
  }
  const session = replayProjectSession(messages, decisions.data)
  if (
    !session.validTranscript ||
    !session.validDecisions ||
    !session.sources.length
  ) {
    return Response.json({ error: "Invalid project history." }, { status: 400 })
  }

  const lastMessage = messages.at(-1)
  const lastText =
    lastMessage?.role === "user"
      ? lastMessage.parts
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("")
          .trim()
      : ""
  const summaryRequested =
    /^(?:אפשר |תנו לי |תן לי |תני לי |בבקשה )?(?:סיכום|סכמו|סכם|סכמי|טיוטה|יצירת טיוטה|מסמך אפיון|summary|draft)(?:\s|[.!?]|$)/iu.test(
      lastText
    ) ||
    /^(?:(?:אפשר |בבקשה |רוצה |רוצים )?(?:לסיים|לסגור|להפסיק)(?:\s+(?:כאן|עכשיו|את השיחה|את האפיון))?|סיימתי|סיימנו|finish|done)[.!?]*$/iu.test(
      lastText
    )

  const stream = createUIMessageStream<ChatUIMessage>({
    originalMessages: messages,
    onError: () => replyError,
    async execute({ writer }) {
      const writeText = (text: string) => {
        const id = crypto.randomUUID()
        writer.write({ type: "text-start", id })
        writer.write({ type: "text-delta", id, delta: text })
        writer.write({ type: "text-end", id })
      }

      writer.write({ type: "start" })
      writer.write({ type: "start-step" })
      if (summaryRequested) {
        const description = session.sources.find(
          (source) => source.type === "user-text"
        )?.text
        writeText(
          buildCanonicalProjectBrief({
            state: session.state,
            profile: detectDiscoveryProfile(description ?? ""),
            description,
          })
        )
      } else {
        const context = promptContext(messages, session)
        const { output, usage } = await generateText({
          model: usesGemini
            ? createGoogle({ apiKey: geminiApiKey })(modelId)
            : modelId,
          system: DISCOVERY_PROMPT,
          prompt: JSON.stringify(context),
          output: Output.object({ schema: discoveryWireSchema }),
          maxOutputTokens: 2048,
          maxRetries: 0,
          abortSignal: req.signal,
        })
        if (req.signal.aborted) {
          writer.write({ type: "abort" })
          return
        }
        const normalizeCandidate = (
          candidate:
            | (typeof output.nextQuestion & {})
            | NonNullable<typeof output.alternativeQuestion>
            | null
            | undefined
        ) => {
          if (!candidate) return null
          const referencedDecision = candidate.decisionRef
            ? output.decisions.find(({ ref }) => ref === candidate.decisionRef)
            : undefined
          const referencedIssue = session.state.issues.find(
            ({ id, status }) =>
              id === candidate.issueId && status !== "invalidated"
          )
          const issue =
            referencedIssue?.status === "open" ? referencedIssue : undefined
          const isReopened = candidate.issueId === context.reopened?.id
          const normalized = {
            ...candidate,
            decisionRef: referencedDecision?.ref,
            issueId: referencedDecision
              ? undefined
              : isReopened ||
                  (referencedIssue &&
                    (candidate.revisitQuote || !candidate.topic))
                ? referencedIssue?.id
                : issue?.id,
            question: buildFallbackQuestion({
              kind: referencedDecision?.kind ?? issue?.kind ?? "gap",
              description: candidate.question,
            }),
            choices: focusedQuestionSchema.safeParse(candidate).success
              ? candidate.choices
              : [],
          }
          return normalized
        }
        const nextQuestion = normalizeCandidate(
          output.nextQuestion ??
            (context.reopened && {
              issueId: context.reopened.id,
              topic: session.state.issues.find(
                ({ id }) => id === context.reopened?.id
              )?.topic,
              topicLabel: context.reopened.description,
              question: context.reopened.description,
              choices: [],
            })
        )
        const alternativeQuestion = normalizeCandidate(
          output.alternativeQuestion
        )
        const turn = discoveryTurnSchema.parse({
          ...output,
          nextQuestion,
          alternativeQuestion,
        })
        const toolCallId = `discovery-turn:${crypto.randomUUID()}`
        const {
          operationId,
          accepted,
          focusIssueId,
          question: selectedQuestion,
        } = applyDiscoveryTurn(session, turn, toolCallId)
        const questionCandidates = Number(Boolean(nextQuestion)) + Number(Boolean(alternativeQuestion))
        const diagnostic = {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          questionCandidates,
          reopened: Boolean(context.reopened),
        }
        if (!accepted) {
          logEvent("warn", "discovery.turn.rejected", diagnostic)
          throw new Error("Discovery turn could not be recorded.")
        }
        writer.write({
          type: "tool-input-available",
          toolName: "update_project_state",
          toolCallId,
          input: turn,
        })
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: { operationId, accepted },
        })

        const focusedIssue = focusIssueId
          ? session.state.issues.find(({ id }) => id === focusIssueId)
          : undefined
        if (focusIssueId) {
          const question =
            selectedQuestion?.question ??
            buildFallbackQuestion(
              focusedIssue ?? {
                kind: "conflict",
                description: "",
              }
            )
          const choices = selectedQuestion?.choices ?? []
          writer.write({
            type: "tool-input-available",
            toolName: "ask_user",
            toolCallId: crypto.randomUUID(),
            input: {
              issueId: focusIssueId,
              questions: [{ question, choices }],
            },
          })
        } else {
          writeText(wrapUp)
        }
        logEvent("info", "discovery.turn", {
          ...diagnostic,
          hasQuestion: Boolean(focusIssueId),
          questionOutcome: focusIssueId
            ? selectedQuestion
              ? "candidate_selected"
              : focusedIssue?.kind === "conflict"
                ? "conflict_selected"
                : "open_issue_selected"
            : questionCandidates ? "no_eligible_candidate" : "no_question_proposed",
        })
      }
      writer.write({ type: "finish-step" })
      writer.write({ type: "finish", finishReason: "stop" })
    },
  })

  return createUIMessageStreamResponse({ stream })
}
