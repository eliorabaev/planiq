import type { ModelMessage } from "ai"
import type { ChatUIMessage } from "@/tools"
import type { ProjectSession } from "./project-state"

const MAX_HISTORY_CHARS = 32_000
const MAX_HISTORY_GROUPS = 14
export const LOCAL_DISCOVERY_CALL_PREFIX = "discovery-local:"

export function prepareGeminiDiscoveryHistory(messages: readonly ModelMessage[]) {
  const history: ModelMessage[] = []
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const hasCall = message.content.some(({ type }) => type === "tool-call")
      if (hasCall) {
        // Stream steps can replay separate model-only blocks before a tool call.
        // Gemini needs that call to follow user input or a tool result.
        while (history.at(-1)?.role === "assistant") history.pop()
      }
    }
    history.push(message)
  }
  // Reopening an issue or retrying can leave an unanswered model-only tail.
  while (history.at(-1)?.role === "assistant") history.pop()
  if (history[0]?.role !== "user") {
    // A bounded history can retain a signed call and its result after pruning the
    // original user turn. Give the retained pair a valid starting turn.
    history.unshift({
      role: "user",
      content: "המשיכו את אפיון הפרויקט לפי ההקשר הזמין.",
    })
  }
  return history
}

export function boundDiscoveryHistory(
  messages: readonly ChatUIMessage[],
  session: ProjectSession
): ChatUIMessage[] {
  const groups = messages.flatMap((message) => {
    const steps: ChatUIMessage["parts"][] = [[]]
    for (const part of message.parts) {
      if (part.type === "step-start" && steps.at(-1)?.length) steps.push([])
      steps
        .at(-1)
        ?.push(
          part.type === "tool-update_project_state" &&
            part.state === "output-available"
            ? {
                ...part,
                output: session.updates.get(part) ?? {
                  operationId: null,
                  accepted: false,
                },
              }
            : part
        )
    }
    return steps
      .filter((parts) => parts.some((part) => part.type !== "step-start"))
      .map((parts) => ({ ...message, parts }))
  })
  const continuation = groups.findLastIndex(({ parts }) =>
    parts.some(
      (part) =>
        part.type === "tool-ask_user" && part.state === "output-available"
    )
  )
  const providerContinuation = groups.findLastIndex(({ parts }) =>
    parts.some(
      (part) =>
        "toolCallId" in part &&
        part.state === "output-available" &&
        !part.toolCallId.startsWith(LOCAL_DISCOVERY_CALL_PREFIX)
    )
  )
  const required = new Map(
    [...new Set([continuation, providerContinuation])].flatMap((index) =>
      index < 0 ? [] : [[index, groups[index]] as const]
    )
  )
  const history: ChatUIMessage[] = []
  const requiredSize = () =>
    [...required.values()].reduce(
      (sum, group) => sum + JSON.stringify(group).length,
      0
    )
  if (requiredSize() > MAX_HISTORY_CHARS) {
    for (const [index, group] of required) {
      required.set(index, {
        ...group,
        parts: group.parts.filter(
          (part) => part.type !== "text" || part.providerMetadata
        ),
      })
    }
  }
  let remaining = MAX_HISTORY_CHARS - requiredSize()
  let optionalCount = 0

  for (let index = groups.length - 1; index >= 0; index--) {
    const continuationGroup = required.get(index)
    if (continuationGroup) {
      history.push(continuationGroup)
      continue
    }
    const group = groups[index]
    const size = JSON.stringify(group).length
    if (
      optionalCount + required.size >= MAX_HISTORY_GROUPS ||
      size > remaining
    ) {
      // Keep the active call and answer even when optional history is oversized.
      continue
    }
    history.push(group)
    optionalCount++
    remaining -= size
  }
  return history.reverse().flatMap((group) => {
    const parts = group.parts.filter(
      (part) =>
        !(
          "toolCallId" in part &&
          part.toolCallId.startsWith(LOCAL_DISCOVERY_CALL_PREFIX)
        )
    )
    const answer = group.parts.find(
      (part) =>
        part.type === "tool-ask_user" &&
        part.state === "output-available" &&
        part.toolCallId.startsWith(LOCAL_DISCOVERY_CALL_PREFIX)
    )
    const converted: ChatUIMessage[] = parts.some(
      (part) => part.type !== "step-start"
    )
      ? [{ ...group, parts }]
      : []
    if (
      answer?.type === "tool-ask_user" &&
      answer.state === "output-available"
    ) {
      converted.push(
        {
          id: group.id,
          role: "assistant",
          parts: answer.input.questions.map(({ question }) => ({
            type: "text",
            text: question,
          })),
        },
        {
          id: group.id,
          role: "user",
          parts: answer.output.map(({ answer }) => ({
            type: "text",
            text: answer,
          })),
        }
      )
    }
    return converted
  })
}

export function outstandingIssues(session: ProjectSession) {
  return session.state.issues.filter(
    ({ status }) =>
      status === "open" || status === "unknown" || status === "deferred"
  )
}
