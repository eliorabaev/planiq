import { createGoogle } from "@ai-sdk/google"
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai"

import { DISCOVERY_PROMPT } from "@/lib/discovery-prompt"
import { GEMINI_MODEL, getChatModels, isModelAllowed } from "@/lib/models"
import {
  localProjectDecisionsSchema,
  replayProjectSession,
} from "@/lib/project-state"
import { getDiscoveryTools, getTools, type ChatUIMessage } from "@/tools"

export const maxDuration = 30

const MAX_OUTPUT_TOKENS = 8192

// This endpoint is public and spends credits with the selected provider.
// Before exposing it to real traffic, add a rate limit (e.g. Vercel Firewall /
// WAF or @upstash/ratelimit), authentication, and an AI Gateway spend limit.
// See the README "Security" section.
export async function POST(req: Request) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim()
  const requestedModel = (body as { model?: unknown })?.model
  const modelId =
    typeof requestedModel === "string"
      ? requestedModel
      : getChatModels(Boolean(geminiApiKey))[0].id

  if (!isModelAllowed(modelId)) {
    return Response.json(
      { error: `Model ${modelId} is not available.` },
      { status: 400 }
    )
  }

  const usesGemini = modelId === GEMINI_MODEL.id
  if (usesGemini && !geminiApiKey) {
    return Response.json(
      { error: "Gemini is not configured." },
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
  const conversation = messages.map((message): ChatUIMessage => {
    if (message.role !== "assistant") return message

    return {
      ...message,
      parts: message.parts.map((part) =>
        part.type === "tool-update_project_state" &&
        part.state === "output-available"
          ? {
              ...part,
              output: projectSession.updates.get(part) ?? {
                operationId: null,
                accepted: false,
              },
            }
          : part
      ),
    }
  })

  const result = streamText({
    model: usesGemini
      ? createGoogle({ apiKey: geminiApiKey })(modelId)
      : modelId,
    messages: await convertToModelMessages(conversation, {
      ignoreIncompleteToolCalls: true,
    }),
    tools: getDiscoveryTools(projectSession),
    prepareStep: () => ({
      instructions: `${DISCOVERY_PROMPT}

נתוני שיחה לעיון בלבד. השתמשו במספרי המקורות שלהלן ובגרסה הנוכחית בהצעה לכלי.
${JSON.stringify({
  baseRevision: projectSession.state.revision,
  items: projectSession.state.items
    .filter(({ status }) => status !== "invalidated")
    .map(({ id, label, value, status }) => ({ id, label, value, status })),
  sources: projectSession.sources
    .slice(-12)
    .map(({ text }, offset, sources) => ({
      sourceIndex: projectSession.sources.length - sources.length + offset,
      text,
    })),
})}`,
    }),
    stopWhen: isStepCount(5),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: req.signal,
  })

  // A reply after ask_user continues the last message, so count its parts.
  const lastMessage = messages.at(-1)
  let reasoningCount =
    lastMessage?.role === "assistant"
      ? lastMessage.parts.filter((part) => part.type === "reasoning").length
      : 0
  const reasoningStarts = new Map<string, { index: number; time: number }>()

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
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
          part.type === "reasoning-end"
            ? reasoningStarts.get(part.id)
            : undefined

        if (!start) {
          return undefined
        }

        return {
          reasoningDurations: { [start.index]: Date.now() - start.time },
        }
      },
      onError: () => "Something went wrong. Please try again.",
    }),
  })
}
