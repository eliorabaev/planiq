import { createGoogle } from "@ai-sdk/google"
import { generateText, Output, validateUIMessages } from "ai"
import { z } from "zod"

import { EXTRACTION_PROMPT } from "@/lib/discovery-prompt"
import { detectDiscoveryProfile } from "@/lib/domain-profiles"
import { logEvent } from "@/lib/logger"
import { GEMINI_MODEL } from "@/lib/models"
import { buildCanonicalProjectBrief } from "@/lib/project-brief"
import {
  applyTranscriptExtraction,
  localProjectDecisionsSchema,
  replayProjectSession,
  transcriptExtractionSchema,
} from "@/lib/project-state"
import { getTools, type ChatUIMessage } from "@/tools"

export const maxDuration = 30

const extractionTimeoutMs = 20_000

const briefRequestSchema = z.object({
  model: z.string().optional(),
  messages: z.unknown(),
  projectDecisions: z.unknown().optional(),
  pendingQuestions: z
    .array(z.string().trim().min(1).max(600))
    .max(8)
    .optional(),
  trigger: z.enum(["open_review", "regenerate"]).optional(),
})

const extractionWireSchema = z.object({
  requirements: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      quote: z.string(),
      kind: transcriptExtractionSchema.shape.requirements.element.shape.kind,
    })
  ),
  superseded: z.array(
    z.object({
      label: z.string(),
      oldValue: z.string(),
      newValue: z.string(),
      oldQuote: z.string(),
      newQuote: z.string(),
    })
  ),
  unresolvedDecisions: z.array(
    z.object({
      topic: z.string(),
      label: z.string(),
      kind: z.enum(["gap", "conflict"]),
      status: z.enum(["open", "unknown", "deferred"]),
      quote: z.string().optional(),
    })
  ),
})

function extractFirstUserDescription(messages: readonly ChatUIMessage[]) {
  return (
    messages
      .find(({ role }) => role === "user")
      ?.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("") ?? ""
  )
}

function formatTranscript(messages: readonly ChatUIMessage[]) {
  const lines: string[] = []
  let index = 0
  for (const message of messages) {
    if (message.role === "user") {
      const text = message.parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("")
        .trim()
      if (text) lines.push(`[${++index}] לקוח: ${text}`)
      continue
    }
    if (message.role !== "assistant") continue

    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n")
      .trim()
    if (text) lines.push(`[${++index}] עוזר: ${text}`)

    for (const part of message.parts) {
      if (part.type !== "tool-ask_user" || part.state !== "output-available") {
        continue
      }
      for (const entry of part.output) {
        if (entry.question.trim()) {
          lines.push(`[${++index}] עוזר: ${entry.question.trim()}`)
        }
        if (entry.answer.trim()) {
          lines.push(`[${++index}] לקוח: ${entry.answer.trim()}`)
        }
      }
    }
  }
  return lines.join("\n\n")
}

function normalizeExtraction(output: z.infer<typeof extractionWireSchema>) {
  return transcriptExtractionSchema.safeParse({
    kind: "transcript_extraction",
    requirements: output.requirements
      .map((item) => ({
        label: item.label.trim().slice(0, 80),
        value: item.value.trim().slice(0, 600),
        quote: item.quote.trim().slice(0, 600),
        kind: item.kind,
      }))
      .filter((item) => item.label && item.value && item.quote)
      .slice(0, 32),
    superseded: output.superseded
      .map((item) => ({
        label: item.label.trim().slice(0, 80),
        oldValue: item.oldValue.trim().slice(0, 600),
        newValue: item.newValue.trim().slice(0, 600),
        oldQuote: item.oldQuote.trim().slice(0, 600),
        newQuote: item.newQuote.trim().slice(0, 600),
      }))
      .filter(
        (item) =>
          item.label &&
          item.oldValue &&
          item.newValue &&
          item.oldQuote &&
          item.newQuote
      )
      .slice(0, 16),
    unresolvedDecisions: output.unresolvedDecisions
      .map((item) => ({
        topic: item.topic.trim().slice(0, 80),
        label: item.label.trim().slice(0, 600),
        kind: item.kind,
        status: item.status,
        ...(item.quote?.trim()
          ? { quote: item.quote.trim().slice(0, 600) }
          : {}),
      }))
      .filter((item) => item.topic && item.label)
      .slice(0, 32),
  })
}

/**
 * Runs one bounded structured extraction call over the interview transcript,
 * validates quotes and projects extracted requirements into canonical project
 * state (preserving human corrections), and renders the deterministic Hebrew
 * specification without a second synthesis call.
 */
export async function POST(req: Request) {
  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const parsedBody = briefRequestSchema.safeParse(rawBody)
  if (!parsedBody.success) {
    return Response.json({ error: "Invalid request payload." }, { status: 400 })
  }

  const requestedModel = parsedBody.data.model
  if (requestedModel !== undefined && requestedModel !== GEMINI_MODEL.id) {
    return Response.json(
      {
        error: `Model ${requestedModel} is not available for brief synthesis.`,
      },
      { status: 400 }
    )
  }

  let messages: ChatUIMessage[]
  try {
    const validated = await validateUIMessages<ChatUIMessage>({
      messages: parsedBody.data.messages,
      tools: getTools(GEMINI_MODEL.id) as Parameters<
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

  const decisions = localProjectDecisionsSchema.safeParse(
    parsedBody.data.projectDecisions ?? []
  )
  if (!decisions.success) {
    return Response.json(
      { error: "Invalid project decisions." },
      { status: 400 }
    )
  }

  const session = replayProjectSession(messages, decisions.data)
  if (!session.validTranscript || !session.validDecisions) {
    return Response.json({ error: "Invalid project history." }, { status: 400 })
  }

  const description = extractFirstUserDescription(messages)
  const profile = detectDiscoveryProfile(description)
  const pendingQuestions = parsedBody.data.pendingQuestions ?? []
  const renderBrief = () =>
    buildCanonicalProjectBrief({
      state: session.state,
      profile,
      description,
      pendingQuestions,
    })

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const transcript = formatTranscript(messages)
  if (!apiKey || !transcript) {
    const fallbackReason = !apiKey ? "missing_api_key" : "empty_transcript"
    logEvent("warn", "brief.extraction.fallback", {
      trigger: parsedBody.data.trigger ?? "open_review",
      reason: fallbackReason,
    })
    return Response.json({
      markdown: renderBrief(),
      mode: "deterministic",
      fallback: true,
      fallbackReason,
      extraction: null,
    })
  }

  const startedAt = Date.now()
  try {
    const signal = AbortSignal.any([
      req.signal,
      AbortSignal.timeout(extractionTimeoutMs),
    ])
    const { output, usage } = await generateText({
      model: createGoogle({ apiKey })(GEMINI_MODEL.id),
      system: EXTRACTION_PROMPT,
      prompt: transcript,
      output: Output.object({ schema: extractionWireSchema }),
      maxOutputTokens: 4096,
      maxRetries: 0,
      abortSignal: signal,
    })

    const normalized = normalizeExtraction(output)
    const toolCallId = `extraction:${crypto.randomUUID()}`
    const applied = normalized.success
      ? applyTranscriptExtraction(session, normalized.data, toolCallId)
      : { operationId: "", accepted: false }

    if (!normalized.success || !applied.accepted) {
      logEvent("warn", "brief.extraction.fallback", {
        trigger: parsedBody.data.trigger ?? "open_review",
        reason: "extraction_rejected",
        durationMs: Date.now() - startedAt,
      })
      return Response.json({
        markdown: renderBrief(),
        mode: "deterministic",
        fallback: true,
        fallbackReason: "extraction_rejected",
        extraction: null,
      })
    }

    logEvent("info", "brief.extraction.completed", {
      trigger: parsedBody.data.trigger ?? "open_review",
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      durationMs: Date.now() - startedAt,
      items: session.state.items.length,
      issues: session.state.issues.length,
    })

    return Response.json({
      markdown: renderBrief(),
      mode: "deterministic",
      fallback: false,
      fallbackReason: null,
      extraction: {
        toolCallId,
        input: normalized.data,
        output: applied,
      },
    })
  } catch (error) {
    const aborted =
      error instanceof Error &&
      (error.name === "AbortError" || error.name === "TimeoutError")
    logEvent("warn", "brief.extraction.fallback", {
      trigger: parsedBody.data.trigger ?? "open_review",
      reason: "provider_error",
      cause: aborted ? "deadline_exceeded" : "provider_error",
      durationMs: Date.now() - startedAt,
    })
    return Response.json({
      markdown: renderBrief(),
      mode: "deterministic",
      fallback: true,
      fallbackReason: "provider_error",
      extraction: null,
    })
  }
}
