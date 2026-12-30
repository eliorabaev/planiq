import { createGoogle } from "@ai-sdk/google"
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  validateUIMessages,
  type ModelMessage,
} from "ai"

import { INTERVIEW_PROMPT } from "@/lib/discovery-prompt"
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
  localProjectDecisionsSchema,
  replayProjectSession,
} from "@/lib/project-state"
import { getTools, type ChatUIMessage } from "@/tools"

export const maxDuration = 30

const replyError = "לא הצלחנו לקבל תשובה. נסו שוב."

/**
 * Converts UI chat history into plain conversational model messages, preserving
 * full interview context and any legacy questionnaire Q&A turns without tools.
 */
function buildConversationMessages(
  messages: readonly ChatUIMessage[]
): ModelMessage[] {
  const conversation: ModelMessage[] = []
  for (const message of messages) {
    if (message.role === "user") {
      const text = message.parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("")
        .trim()
      if (text) conversation.push({ role: "user", content: text })
      continue
    }
    if (message.role !== "assistant") continue

    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n")
      .trim()
    if (text) conversation.push({ role: "assistant", content: text })

    // Keep historical questionnaire Q&A readable as plain dialogue context.
    for (const part of message.parts) {
      if (part.type !== "tool-ask_user" || part.state !== "output-available") {
        continue
      }
      for (const entry of part.output) {
        if (entry.question.trim()) {
          conversation.push({ role: "assistant", content: entry.question.trim() })
        }
        if (entry.answer.trim()) {
          conversation.push({ role: "user", content: entry.answer.trim() })
        }
      }
    }
  }
  return conversation
}

/**
 * Handles natural Hebrew discovery interview turns using full conversation
 * history and one Gemini generation per turn, without per-turn structured
 * state extraction or tool bookkeeping.
 */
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
        const conversation = buildConversationMessages(messages)
        const { text, usage } = await generateText({
          model: usesGemini
            ? createGoogle({ apiKey: geminiApiKey })(modelId)
            : modelId,
          system: INTERVIEW_PROMPT,
          messages: conversation,
          maxOutputTokens: 2048,
          maxRetries: 0,
          abortSignal: req.signal,
        })
        if (req.signal.aborted) {
          writer.write({ type: "abort" })
          return
        }
        const reply = text.trim()
        if (!reply) {
          throw new Error("Empty discovery reply.")
        }
        writeText(reply)
        logEvent("info", "discovery.turn", {
          mode: "interview",
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
        })
      }
      writer.write({ type: "finish-step" })
      writer.write({ type: "finish", finishReason: "stop" })
    },
  })

  return createUIMessageStreamResponse({ stream })
}
