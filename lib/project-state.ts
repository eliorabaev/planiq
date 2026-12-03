import { z } from "zod"

import type { ChatUIMessage } from "@/tools"

const field = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(600),
})

export const projectUpdateSchema = z.object({
  fields: z
    .array(field.extend({ status: z.enum(["proposed", "open"]) }))
    .min(1)
    .max(8),
})

export const projectUpdateResultSchema = z.object({
  fields: z.array(
    field.extend({
      status: z.enum(["proposed", "open", "confirmed", "not_applicable"]),
      sourceMessageId: z.string().nullable(),
    })
  ),
})

type ProjectUpdate = z.infer<typeof projectUpdateSchema>
type ProjectUpdateResult = z.infer<typeof projectUpdateResultSchema>
type ProjectField = ProjectUpdateResult["fields"][number]
type ProjectUpdatePart = Extract<
  ChatUIMessage["parts"][number],
  { type: "tool-update_project_state" }
>

export type ProjectSession = {
  fields: Map<string, ProjectField>
  evidence: Map<string, string>
  updates: Map<ProjectUpdatePart, ProjectUpdateResult>
}

const openAnswers = new Set([
  "לא יודע",
  "לא יודעת",
  "לא יודע כרגע",
  "לא יודעת כרגע",
  "לא יודע/ת כרגע",
  "לא ידוע",
  "לא ידוע כרגע",
  "לא בטוח",
  "לא בטוחה",
])
const notApplicableAnswers = new Set([
  "לא רלוונטי",
  "לא רלוונטית",
  "לא ישים",
  "לא ישימה",
  "n/a",
  "not applicable",
])

export function applyProjectUpdate(
  session: ProjectSession,
  update: ProjectUpdate
): ProjectUpdateResult {
  const fields = new Map<string, ProjectField>()

  for (const entry of update.fields) {
    const answer = entry.value
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[.!…]+$/, "")
    const source = session.evidence.get(entry.value) ?? null
    const sourceMessageId =
      entry.status === "open" && !openAnswers.has(answer) ? null : source
    let status: ProjectField["status"] = entry.status
    if (sourceMessageId && status === "proposed") {
      status = notApplicableAnswers.has(answer)
        ? "not_applicable"
        : openAnswers.has(answer)
          ? "open"
          : "confirmed"
    }

    const previous = session.fields.get(entry.key)
    if (
      !sourceMessageId &&
      (previous?.status === "confirmed" ||
        previous?.status === "not_applicable")
    ) {
      continue
    }

    const result = { ...entry, status, sourceMessageId }
    session.fields.set(entry.key, result)
    fields.set(entry.key, result)
  }

  return { fields: [...fields.values()] }
}

export function replayProjectSession(
  messages: readonly ChatUIMessage[]
): ProjectSession {
  const session: ProjectSession = {
    fields: new Map(),
    evidence: new Map(),
    updates: new Map(),
  }

  for (const message of messages) {
    if (message.role === "user") {
      const answer = message.parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("")
        .trim()
      session.evidence.clear()
      if (answer) session.evidence.set(answer, message.id)
      continue
    }
    if (message.role !== "assistant") continue

    let foundAnswers = false
    for (const part of message.parts) {
      if (part.type === "tool-ask_user" && part.state === "output-available") {
        const questions = part.input.questions
        if (
          part.output.length !== questions.length ||
          part.output.some(
            (answer, index) => answer.question !== questions[index].question
          )
        )
          continue

        if (!foundAnswers) session.evidence.clear()
        foundAnswers = true
        for (const { answer } of part.output) {
          if (answer.trim()) session.evidence.set(answer.trim(), message.id)
        }
      }

      if (
        part.type === "tool-update_project_state" &&
        part.state === "output-available"
      ) {
        const parsed = projectUpdateSchema.safeParse(part.input)
        if (parsed.success) {
          session.updates.set(part, applyProjectUpdate(session, parsed.data))
        }
      }
    }
  }

  return session
}

export function readProjectState(messages: readonly ChatUIMessage[]) {
  return { fields: [...replayProjectSession(messages).fields.values()] }
}
