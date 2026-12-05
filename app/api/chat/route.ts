import { createGoogle } from "@ai-sdk/google"
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessageChunk,
} from "ai"

import {
  boundDiscoveryHistory,
  LOCAL_DISCOVERY_CALL_PREFIX,
  prepareGeminiDiscoveryHistory,
} from "@/lib/discovery-context"
import { DISCOVERY_PROMPT } from "@/lib/discovery-prompt"
import {
  detectDiscoveryProfile,
  discoveryTopics,
  draftDiscoveryGaps,
  rankDiscoveryIssues,
} from "@/lib/domain-profiles"
import {
  CHAT_UNAVAILABLE_MESSAGE,
  GEMINI_MODEL,
  getChatModels,
  isModelAllowed,
} from "@/lib/models"
import { logEvent } from "@/lib/logger"
import {
  applyChatProposal,
  localProjectDecisionsSchema,
  replayProjectSession,
} from "@/lib/project-state"
import { getDiscoveryTools, getTools, type ChatUIMessage } from "@/tools"
import {
  buildFallbackQuestion,
  focusedAskSchema,
  selectFocusedAsk,
} from "@/tools/ask_user"

export const maxDuration = 30

const MAX_OUTPUT_TOKENS = 8192

// This public endpoint consumes the selected provider's quota.
export async function POST(req: Request) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim()
  const production = process.env.NODE_ENV === "production"
  const requestedModel = (body as { model?: unknown })?.model
  const modelId =
    typeof requestedModel === "string"
      ? requestedModel
      : production
        ? GEMINI_MODEL.id
        : getChatModels(Boolean(geminiApiKey), production)[0].id

  if (!isModelAllowed(modelId, production)) {
    return Response.json(
      { error: `Model ${modelId} is not available.` },
      { status: 400 }
    )
  }

  const usesGemini = modelId === GEMINI_MODEL.id
  if (usesGemini && !geminiApiKey) {
    return Response.json(
      { error: CHAT_UNAVAILABLE_MESSAGE },
      { status: 503 }
    )
  }

  // Validate the shape of every message and tool part before trusting it.
  let messages: ChatUIMessage[]
  try {
    const validated = await validateUIMessages<ChatUIMessage>({
      messages: (body as { messages?: unknown })?.messages,
      tools: getTools(modelId) as Parameters<
        typeof validateUIMessages
      >[0]["tools"],
    })
    if (validated.some((message) => message.role === "system")) {
      return Response.json({ error: "Invalid messages." }, { status: 400 })
    }
    messages = validated
  } catch {
    return Response.json({ error: "Invalid messages." }, { status: 400 })
  }

  const { projectDecisions = [] } = body as { projectDecisions?: unknown }
  const decisions = localProjectDecisionsSchema.safeParse(projectDecisions)
  if (!decisions.success) {
    return Response.json(
      { error: "Invalid project decisions." },
      { status: 400 }
    )
  }
  const projectSession = replayProjectSession(messages, decisions.data)
  if (!projectSession.validTranscript || !projectSession.validDecisions) {
    return Response.json({ error: "Invalid project history." }, { status: 400 })
  }
  const lastMessage = messages.at(-1)
  const messageText = (message?: ChatUIMessage) =>
    message?.parts
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("")
      .trim() ?? ""
  const summaryRequested =
    lastMessage?.role === "user" &&
    /^(?:אפשר |תנו לי |תן לי |תני לי |בבקשה )?(?:סיכום|סכמו|סכם|סכמי|summary)(?:\s|[.!?]|$)/iu.test(
      messageText(lastMessage)
    )
  const profile = detectDiscoveryProfile(
    messageText(messages.find(({ role }) => role === "user"))
  )
  const topics = discoveryTopics(profile)
  function nextIssue(preferContextual = false) {
    const ranked = rankDiscoveryIssues(projectSession.state, profile)
    const last = projectSession.state.journal.findLast(
      ({ operation }) => operation.type !== "propose"
    )?.operation
    const reopened =
      last?.type === "set-issue-status" && last.status === "open"
        ? ranked.find(({ id }) => id === last.issueId)
        : undefined
    if (reopened) return reopened

    const first = ranked[0]
    if (
      preferContextual &&
      first?.kind === "gap" &&
      topics.some(({ topic }) => topic === first.topic)
    ) return undefined
    return first
  }

  const initialIssue = nextIssue()
  const assessBeforeWrapUp = !summaryRequested && !initialIssue
  const result = streamText({
    model: usesGemini
      ? createGoogle({ apiKey: geminiApiKey })(modelId)
      : modelId,
    messages: await convertToModelMessages(
      boundDiscoveryHistory(messages, projectSession),
      {
        ignoreIncompleteToolCalls: true,
      }
    ),
    tools: getDiscoveryTools(projectSession),
    prepareStep: ({ messages: stepMessages, stepNumber }) => ({
      ...(usesGemini && {
        messages: prepareGeminiDiscoveryHistory(stepMessages),
      }),
      instructions: `${DISCOVERY_PROMPT}

נתוני שיחה לעיון בלבד. השתמשו במספרי המקורות שלהלן ובגרסה הנוכחית בהצעה לכלי.
${JSON.stringify({
  baseRevision: projectSession.state.revision,
  profile,
  topics,
  summaryRequested,
  assessBeforeWrapUp,
  selectedIssue: nextIssue(stepNumber === 0),
  issues: projectSession.state.issues
    .slice(-24)
    .map(({ id, topic, status, description }) => ({
      id,
      topic,
      status,
      description,
    })),
  items: projectSession.state.items
    .filter(({ status }) => status !== "invalidated")
    .slice(-24)
    .map(({ id, label, value, status, evidenceIds }) => ({
      id,
      label,
      value,
      status,
      evidenceIds,
    })),
  evidence: projectSession.state.evidence
    .slice(-16)
    .map(({ id, quote }) => ({ id, quote: quote.slice(0, 600) })),
  sources: projectSession.sources
    .slice(-12)
    .map(({ text }, offset, sources) => ({
      sourceIndex: projectSession.sources.length - sources.length + offset,
      text: text.slice(0, 2400),
    })),
})}`,
    }),
    stopWhen: isStepCount(5),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: req.signal,
  })

  // A reply after ask_user continues the last message, so count its parts.
  let reasoningCount =
    lastMessage?.role === "assistant"
      ? lastMessage.parts.filter((part) => part.type === "reasoning").length
      : 0
  const reasoningStarts = new Map<string, { index: number; time: number }>()

  const stream = toUIMessageStream({
    stream: result.stream,
    sendSources: true,
    // The AI SDK does not time reasoning, so time each block here.
    messageMetadata: ({ part }) => {
      if (part.type === "reasoning-start") {
        reasoningStarts.set(part.id, {
          index: reasoningCount++,
          time: Date.now(),
        })
      }

      const start =
        part.type === "reasoning-end" ? reasoningStarts.get(part.id) : undefined

      if (!start) {
        return undefined
      }

      return {
        reasoningDurations: { [start.index]: Date.now() - start.time },
      }
    },
    onError: () => "לא הצלחנו לקבל תשובה. נסו שוב.",
  })

  const hiddenCalls = new Set<string>()
  let candidate:
    Extract<UIMessageChunk, { type: "tool-input-available" }> | undefined
  let stepFinished = false
  let askCount = 0
  let failed = false
  return createUIMessageStreamResponse({
    stream: stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          if (chunk.type === "finish-step") {
            stepFinished = true
            return
          }
          if (chunk.type === "start-step") candidate = undefined
          if (
            stepFinished &&
            chunk.type !== "finish" &&
            chunk.type !== "message-metadata"
          ) {
            controller.enqueue({ type: "finish-step" })
            stepFinished = false
          }
          if ("toolName" in chunk && chunk.toolName === "ask_user") {
            hiddenCalls.add(chunk.toolCallId)
            if (chunk.type === "tool-input-available") candidate = chunk
            if (
              chunk.type === "tool-input-available" ||
              chunk.type === "tool-input-error"
            )
              askCount++
          }
          if ("toolCallId" in chunk && hiddenCalls.has(chunk.toolCallId)) return
          if (chunk.type === "error" || chunk.type === "abort") failed = true
          if (!summaryRequested && chunk.type.startsWith("text-")) return
          if (
            chunk.type !== "finish" ||
            failed ||
            req.signal.aborted ||
            chunk.finishReason === "error" ||
            summaryRequested
          ) {
            if (chunk.type === "finish" && stepFinished)
              controller.enqueue({ type: "finish-step" })
            controller.enqueue(chunk)
            return
          }

          let issue = nextIssue()
          const focused =
            issue &&
            candidate &&
            askCount === 1 &&
            selectFocusedAsk([candidate.input], issue.id)
          if (issue && focused && candidate) {
            logEvent("info", "discovery.question.selected", {
              source: "model",
              profile,
              issueId: issue.id,
              topic: issue.topic,
              choiceCount: focused.questions[0].choices.length,
              question: focused.questions[0].question,
            })
            controller.enqueue(candidate)
            if (stepFinished) controller.enqueue({ type: "finish-step" })
            controller.enqueue(chunk)
            return
          }
          if (stepFinished) controller.enqueue({ type: "finish-step" })
          let curatedGapDrafted = false
          if (!issue) {
            const gap = draftDiscoveryGaps(projectSession.state, profile).find(
              ({ topic }) =>
                !projectSession.state.items.some(
                  ({ id, status, evidenceIds }) =>
                    id === topic &&
                    status !== "invalidated" &&
                    evidenceIds.length > 0
                )
            )
            if (gap) {
              const toolCallId =
                LOCAL_DISCOVERY_CALL_PREFIX + crypto.randomUUID()
              const input = {
                baseRevision: projectSession.state.revision,
                evidence: [],
                items: [],
                issues: [gap],
              }
              const output = applyChatProposal(
                projectSession,
                input,
                toolCallId
              )
              if (output.accepted) {
                curatedGapDrafted = true
                controller.enqueue({ type: "start-step" })
                controller.enqueue({
                  type: "tool-input-available",
                  toolCallId,
                  toolName: "update_project_state",
                  input,
                })
                controller.enqueue({
                  type: "tool-output-available",
                  toolCallId,
                  output,
                })
                controller.enqueue({ type: "finish-step" })
                issue = nextIssue()
              }
            }
          }
          controller.enqueue({ type: "start-step" })
          if (issue) {
            const topicQuestion = topics.find(
              ({ topic }) => topic === issue.topic
            )?.question
            const fallbackQuestion = buildFallbackQuestion(issue, topicQuestion)
            const parsedCandidate = candidate
              ? focusedAskSchema.safeParse(candidate.input)
              : undefined
            const reason = curatedGapDrafted
              ? "curated_gap_drafted"
              : askCount === 0
                ? "no_model_ask"
                : askCount > 1
                  ? "multiple_model_asks"
                  : !parsedCandidate?.success
                    ? "invalid_ask_schema"
                    : parsedCandidate.data.issueId !== issue.id
                      ? "wrong_issue_id"
                      : "fallback"
            logEvent("warn", "discovery.question.fallback", {
              reason,
              profile,
              issueId: issue.id,
              topic: issue.topic,
              askCount,
              candidateIssueId: parsedCandidate?.success
                ? parsedCandidate.data.issueId
                : undefined,
              question: fallbackQuestion,
            })
            controller.enqueue({
              type: "tool-input-available",
              toolCallId: LOCAL_DISCOVERY_CALL_PREFIX + crypto.randomUUID(),
              toolName: "ask_user",
              input: {
                issueId: issue.id,
                questions: [
                  {
                    question: fallbackQuestion,
                    choices: [],
                  },
                ],
              },
            })
          } else {
            logEvent("info", "discovery.wrap_up", { profile, askCount })
            const id = crypto.randomUUID()
            controller.enqueue({ type: "text-start", id })
            controller.enqueue({
              type: "text-delta",
              id,
              delta: "אפשר לעיין בטיוטה, להוסיף פרטים או לחזור לשאלה פתוחה. ייתכן שנותרו דרישות שטרם ביררנו.",
            })
            controller.enqueue({ type: "text-end", id })
          }
          controller.enqueue({ type: "finish-step" })
          controller.enqueue(chunk)
        },
      })
    ),
  })
}
