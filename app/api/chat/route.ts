import { createGoogle } from "@ai-sdk/google"
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  streamText,
  tool,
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
  eligibleCuratedGaps,
  isStaticDiscoveryTopic,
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
  applyChatProposalWithDiagnostics,
  chatProposalResultSchema,
  chatProposalSchema,
  localProjectDecisionsSchema,
  replayProjectSession,
  type ChatProposalDiagnostics,
  type ChatProposalRejectionReason,
  type ProjectIssue,
} from "@/lib/project-state"
import { getDiscoveryTools, getTools, type ChatUIMessage } from "@/tools"
import {
  askFocusedQuestion,
  buildFallbackQuestion,
  focusedAskSchema,
  selectFocusedAsk,
} from "@/tools/ask_user"

export const maxDuration = 30

const MAX_OUTPUT_TOKENS = 8192
const MAX_DISCOVERY_STEPS = 5
const RECOVERY_TIMEOUT_MS = 8_000
const REQUEST_DEADLINE_BUFFER_MS = 25_000
const MIN_RECOVERY_BUDGET_MS = 1_500

type StateUpdateFailureReason = ChatProposalRejectionReason | "tool_input_error"

const STATE_UPDATE_ERROR_HINTS: Record<StateUpdateFailureReason, string> = {
  duplicate_evidence_id:
    "An evidence ID already exists or repeats; give every new evidence entry a fresh unique ID (e.g. append -r<baseRevision>).",
  duplicate_item_id:
    "An item ID collides with an existing item or issue ID (items and issues share one ID namespace) or repeats; pick a fresh unique item ID.",
  duplicate_issue_id:
    "An issue ID collides with an existing issue or item ID (items and issues share one ID namespace) or repeats; pick a fresh unique issue ID.",
  duplicate_reference_id:
    "Remove duplicate IDs inside evidenceIds or dependsOnItemIds.",
  "duplicate-id":
    "An ID already exists or repeats; use fresh globally unique IDs across evidence, items, and issues.",
  "stale-revision":
    "Use the current baseRevision shown in this step's state payload.",
  evidence_quote_not_found:
    "Cite an exact substring from the addressed sourceIndex text, or omit evidenceIds when proposing a curated gap.",
  ambiguous_evidence_quote:
    "Provide the UTF-16 start offset for a repeated quote, or cite a longer unique quote.",
  missing_evidence_source:
    "Use a valid sourceIndex present in sources.",
  "invalid-evidence":
    "Ensure each evidence entry cites an exact verified span from sources.",
  "missing-reference":
    "Ensure all evidenceIds and dependsOnItemIds reference existing or newly proposed IDs in this batch.",
  "invalid-transition":
    "Do not depend on invalidated items.",
  invalid_schema:
    "Match the exact update_project_state schema and include at least one item or issue.",
  invalid_operation_id:
    "Retry update_project_state with a valid proposal payload.",
  "invalid-operation":
    "Match the exact update_project_state schema and include at least one item or issue.",
  reserved_legacy_id:
    "Do not use IDs starting with legacy:.",
  "wrong-project":
    "Retry with the current session state.",
  tool_input_error:
    "Fix malformed update_project_state arguments to match the tool schema.",
}

function stateUpdateErrorHint(reason: StateUpdateFailureReason): string {
  return STATE_UPDATE_ERROR_HINTS[reason]
}

/**
 * Handles discovery chat turns by coordinating multi-step model tool calls,
 * curated gap surfacing, bounded question recovery, and deterministic fallback.
 */
export async function POST(req: Request) {
  const requestStartedAt = Date.now()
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

  const model = usesGemini
    ? createGoogle({ apiKey: geminiApiKey })(modelId)
    : modelId
  const initialModelMessages = await convertToModelMessages(
    boundDiscoveryHistory(messages, projectSession),
    {
      ignoreIncompleteToolCalls: true,
    }
  )
  const presentedIssueIds = new Set<string>()
  let lastStateUpdateError: StateUpdateFailureReason | undefined
  let lastProposalRejectionReason: StateUpdateFailureReason | undefined

  const isCuratedIssue = (issue: Pick<ProjectIssue, "id" | "topic">) =>
    isStaticDiscoveryTopic(issue.topic) || issue.id.startsWith("discovery:")
  const safeTopic = (topic: string) =>
    isStaticDiscoveryTopic(topic) ? topic : "contextual"
  const logStateUpdate = (
    source: "model" | "server_curated_gap",
    diagnostics: ChatProposalDiagnostics
  ) => {
    logEvent(
      diagnostics.result.accepted ? "info" : "warn",
      "discovery.state_update",
      {
        source,
        profile,
        accepted: diagnostics.result.accepted,
        itemCount: diagnostics.itemCount,
        issueCount: diagnostics.issueCount,
        evidenceCount: diagnostics.evidenceCount,
        revision: projectSession.state.revision,
        ...(diagnostics.reason ? { reason: diagnostics.reason } : {}),
      }
    )
  }

  function buildDiscoveryInstructions(
    stepNumber: number,
    selectedIssueOverride?: ProjectIssue
  ) {
    const openIssue = selectedIssueOverride ?? nextIssue(false)
    const curatedGaps = eligibleCuratedGaps(projectSession.state, profile)
    const selectedIssue =
      selectedIssueOverride ?? nextIssue(stepNumber === 0)
    if (selectedIssue) presentedIssueIds.add(selectedIssue.id)

    // Wrap-up assessment applies only when neither contextual issues nor
    // unaddressed curated gaps remain.
    const assessBeforeWrapUp =
      !summaryRequested && !openIssue && curatedGaps.length === 0
    const exposedCuratedGaps =
      !summaryRequested &&
      !selectedIssueOverride &&
      !selectedIssue &&
      !openIssue &&
      curatedGaps.length > 0
        ? curatedGaps.slice(0, 3).map(({ id, topic, kind, description }) => ({
            id,
            topic,
            kind,
            description,
          }))
        : undefined

    return `${DISCOVERY_PROMPT}

נתוני שיחה לעיון בלבד. השתמשו במספרי המקורות שלהלן ובגרסה הנוכית בהצעה לכלי.
${JSON.stringify({
  baseRevision: projectSession.state.revision,
  profile,
  topics,
  summaryRequested,
  assessBeforeWrapUp,
  selectedIssue,
  ...(exposedCuratedGaps ? { eligibleCuratedGaps: exposedCuratedGaps } : {}),
  ...(lastStateUpdateError
    ? {
        lastStateUpdateError,
        lastStateUpdateHint: stateUpdateErrorHint(lastStateUpdateError),
      }
    : {}),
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
})}`
  }

  async function recoverFocusedAsk(issue: ProjectIssue) {
    if (req.signal.aborted) {
      return { ok: false as const, reason: "recovery_aborted" as const }
    }
    const remainingMs =
      REQUEST_DEADLINE_BUFFER_MS - (Date.now() - requestStartedAt)
    if (remainingMs < MIN_RECOVERY_BUDGET_MS) {
      return { ok: false as const, reason: "recovery_skipped_budget" as const }
    }
    const recoverySignal = AbortSignal.any([
      req.signal,
      AbortSignal.timeout(Math.min(RECOVERY_TIMEOUT_MS, remainingMs)),
    ])
    try {
      const recovery = await generateText({
        model,
        system: buildDiscoveryInstructions(0, issue),
        messages: usesGemini
          ? prepareGeminiDiscoveryHistory(initialModelMessages)
          : initialModelMessages,
        tools: {
          ask_user: askFocusedQuestion,
          // Schema-only declaration so historical update_project_state tool
          // turns validate without permitting state mutation during recovery.
          update_project_state: tool({
            inputSchema: chatProposalSchema,
            outputSchema: chatProposalResultSchema,
          }),
        },
        toolChoice: { type: "tool", toolName: "ask_user" },
        maxOutputTokens: 2048,
        maxRetries: 0,
        abortSignal: recoverySignal,
      })
      const askInputs = recovery.toolCalls
        .filter((call) => call.toolName === "ask_user")
        .map((call) => call.input)
      const focused = selectFocusedAsk(askInputs, issue.id)
      if (!focused) {
        return { ok: false as const, reason: "recovery_invalid_ask" as const }
      }
      return { ok: true as const, input: focused }
    } catch {
      return {
        ok: false as const,
        reason: req.signal.aborted
          ? ("recovery_aborted" as const)
          : ("recovery_failed" as const),
      }
    }
  }

  const result = streamText({
    model,
    messages: initialModelMessages,
    tools: getDiscoveryTools(projectSession, (diagnostics) => {
      logStateUpdate("model", diagnostics)
      lastStateUpdateError = diagnostics.result.accepted
        ? undefined
        : diagnostics.reason
      if (!diagnostics.result.accepted && diagnostics.reason) {
        lastProposalRejectionReason = diagnostics.reason
      }
    }),
    prepareStep: ({ messages: stepMessages, stepNumber }) => ({
      ...(usesGemini && {
        messages: prepareGeminiDiscoveryHistory(stepMessages),
      }),
      instructions: buildDiscoveryInstructions(stepNumber),
    }),
    stopWhen: isStepCount(MAX_DISCOVERY_STEPS),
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
  let stepCount = 0
  let stepAskCount = 0
  let askCount = 0
  let failed = false
  return createUIMessageStreamResponse({
    stream: stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        async transform(chunk, controller) {
          if (chunk.type === "finish-step") {
            stepFinished = true
            return
          }
          if (chunk.type === "start-step") {
            stepCount++
            stepAskCount = 0
            candidate = undefined
          }
          if (
            stepFinished &&
            chunk.type !== "finish" &&
            chunk.type !== "message-metadata"
          ) {
            controller.enqueue({ type: "finish-step" })
            stepFinished = false
          }
          if (
            chunk.type === "tool-input-error" &&
            chunk.toolName === "update_project_state"
          ) {
            lastStateUpdateError = "tool_input_error"
            lastProposalRejectionReason = "tool_input_error"
            logEvent("warn", "discovery.state_update", {
              source: "model",
              profile,
              accepted: false,
              itemCount: 0,
              issueCount: 0,
              evidenceCount: 0,
              revision: projectSession.state.revision,
              reason: "tool_input_error",
            })
          }
          if ("toolName" in chunk && chunk.toolName === "ask_user") {
            hiddenCalls.add(chunk.toolCallId)
            if (chunk.type === "tool-input-available") candidate = chunk
            if (
              chunk.type === "tool-input-available" ||
              chunk.type === "tool-input-error"
            ) {
              stepAskCount++
              askCount++
            }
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
            stepAskCount === 1 &&
            selectFocusedAsk([candidate.input], issue.id)
          if (issue && focused && candidate) {
            logEvent("info", "discovery.question.selected", {
              source: "model",
              profile,
              issueKind: issue.kind,
              isCurated: isCuratedIssue(issue),
              topic: safeTopic(issue.topic),
              choiceCount: focused.questions[0].choices.length,
              hasChoices: focused.questions[0].choices.length > 0,
              stepCount,
            })
            controller.enqueue(candidate)
            if (stepFinished) controller.enqueue({ type: "finish-step" })
            controller.enqueue(chunk)
            return
          }
          if (stepFinished) {
            controller.enqueue({ type: "finish-step" })
            stepFinished = false
          }
          let curatedGapDrafted = false
          if (!issue) {
            const gap = eligibleCuratedGaps(projectSession.state, profile)[0]
            if (gap) {
              const toolCallId =
                LOCAL_DISCOVERY_CALL_PREFIX + crypto.randomUUID()
              const input = {
                baseRevision: projectSession.state.revision,
                evidence: [],
                items: [],
                issues: [gap],
              }
              const diagnostics = applyChatProposalWithDiagnostics(
                projectSession,
                input,
                toolCallId
              )
              logStateUpdate("server_curated_gap", diagnostics)
              const output = diagnostics.result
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
          if (issue) {
            const recoveryAttempted = !presentedIssueIds.has(issue.id)
            const recovered = recoveryAttempted
              ? await recoverFocusedAsk(issue)
              : undefined
            if (recovered?.ok) {
              logEvent("info", "discovery.question.selected", {
                source: "recovery_model",
                profile,
                issueKind: issue.kind,
                isCurated: isCuratedIssue(issue),
                topic: safeTopic(issue.topic),
                choiceCount: recovered.input.questions[0].choices.length,
                hasChoices: recovered.input.questions[0].choices.length > 0,
                stepCount,
              })
              controller.enqueue({ type: "start-step" })
              controller.enqueue({
                type: "tool-input-available",
                toolCallId: LOCAL_DISCOVERY_CALL_PREFIX + crypto.randomUUID(),
                toolName: "ask_user",
                input: recovered.input,
              })
              controller.enqueue({ type: "finish-step" })
              controller.enqueue(chunk)
              return
            }
            if (req.signal.aborted) {
              controller.enqueue(chunk)
              return
            }

            const topicQuestion = topics.find(
              ({ topic }) => topic === issue.topic
            )?.question
            const fallbackQuestion = buildFallbackQuestion(issue, topicQuestion)
            const parsedCandidate = candidate
              ? focusedAskSchema.safeParse(candidate.input)
              : undefined
            const reason = curatedGapDrafted
              ? "curated_gap_drafted"
              : stepAskCount === 0
                ? lastStateUpdateError
                  ? "proposal_rejected_no_ask"
                  : stepCount >= MAX_DISCOVERY_STEPS
                    ? "step_budget_exhausted"
                    : "no_model_ask"
                : stepAskCount > 1
                  ? "multiple_model_asks"
                  : !parsedCandidate?.success
                    ? "invalid_ask_schema"
                    : parsedCandidate.data.issueId !== issue.id
                      ? "wrong_issue_id"
                      : "fallback"
            logEvent("warn", "discovery.question.fallback", {
              source: "fallback",
              reason,
              profile,
              issueKind: issue.kind,
              isCurated: isCuratedIssue(issue),
              topic: safeTopic(issue.topic),
              askCount,
              stepCount,
              curatedGapDrafted,
              recoveryAttempted,
              ...(recovered && !recovered.ok
                ? { recoveryReason: recovered.reason }
                : {}),
              ...(lastProposalRejectionReason
                ? { lastProposalRejectionReason }
                : {}),
            })
            controller.enqueue({ type: "start-step" })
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
            logEvent("info", "discovery.wrap_up", {
              profile,
              askCount,
              stepCount,
              assessBeforeWrapUp: true,
            })
            controller.enqueue({ type: "start-step" })
            const id = crypto.randomUUID()
            controller.enqueue({ type: "text-start", id })
            controller.enqueue({
              type: "text-delta",
              id,
              delta:
                "אפשר לעיין בטיוטה, להוסיף פרטים או לחזור לשאלה פתוחה. ייתכן שנותרו דרישות שטרם ביררנו.",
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
