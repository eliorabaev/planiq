import { validateUIMessages } from "ai"
import { z } from "zod"

import { synthesizeProjectBrief } from "@/lib/brief-synthesis"
import { detectDiscoveryProfile } from "@/lib/domain-profiles"
import { GEMINI_MODEL } from "@/lib/models"
import {
  localProjectDecisionsSchema,
  replayProjectSession,
} from "@/lib/project-state"
import { getTools, type ChatUIMessage } from "@/tools"

export const maxDuration = 30

const briefRequestSchema = z.object({
  model: z.string().optional(),
  messages: z.unknown(),
  projectDecisions: z.unknown().optional(),
  pendingQuestions: z.array(z.string().trim().min(1).max(600)).max(8).optional(),
  trigger: z.enum(["open_review", "regenerate"]).optional(),
})

function extractFirstUserDescription(messages: readonly ChatUIMessage[]) {
  return (
    messages
      .find(({ role }) => role === "user")
      ?.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("") ?? ""
  )
}

/**
 * Generates a client-facing Hebrew requirements brief strictly from server-replayed
 * canonical project state using a single bounded Gemini call, falling back cleanly
 * to the deterministic renderer on provider unavailability or grounding failure.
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
      { error: `Model ${requestedModel} is not available for brief synthesis.` },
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

  const artifact = await synthesizeProjectBrief({
    input: {
      state: session.state,
      profile,
      description,
      pendingQuestions: parsedBody.data.pendingQuestions ?? [],
    },
    apiKey: process.env.GEMINI_API_KEY,
    signal: req.signal,
    trigger: parsedBody.data.trigger,
  })

  return Response.json({
    markdown: artifact.markdown,
    mode: artifact.mode,
    fallback: artifact.fallback,
    fallbackReason: artifact.fallbackReason,
  })
}
