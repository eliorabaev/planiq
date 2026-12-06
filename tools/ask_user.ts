import { tool } from "ai"
import { z } from "zod"

const question = z.object({
  question: z.string(),
  choices: z.array(z.string()).length(3),
})

export const issueActions = {
  unknown: "לא ידוע כרגע",
  not_applicable: "לא רלוונטי",
  deferred: "לדחות להמשך",
} as const

export const focusedQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1)
    .max(220)
    .regex(/^[^?？\r\n]+[?？]$/u),
  choices: z
    .array(z.string().trim().min(1).max(80))
    .max(3)
    .refine(
      (choices) =>
        choices.length === 0 ||
        (choices.length === 3 &&
          new Set(choices.map((choice) => choice.toLowerCase())).size === 3 &&
          choices.every(
            (choice) =>
              !/[?？\r\n]/u.test(choice) &&
              !Object.values<string>(issueActions).includes(choice)
          ))
    ),
})

export const focusedAskSchema = z.strictObject({
  issueId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/),
  questions: z.array(focusedQuestionSchema).length(1),
})

const outputSchema = z.array(
  z.object({
    question: z.string(),
    answer: z.string(),
    action: z.enum(["unknown", "not_applicable", "deferred"]).optional(),
  })
)

export const askUser = tool({
  inputSchema: z.union([
    focusedAskSchema,
    z.strictObject({ questions: z.array(question).min(1) }),
  ]),
  outputSchema,
})

export const askFocusedQuestion = tool({
  description:
    "Ask one clear, contextual question about the selected open issue. Use zero choices for free text or exactly three short distinct choices. Do not repeat the question in prose.",
  inputSchema: focusedAskSchema,
  outputSchema,
})

/**
 * Validates that the model proposed exactly one structurally valid question
 * bound to the selected issueId, decoupling natural question phrasing from
 * the internal issue description.
 */
export function selectFocusedAsk(
  candidates: readonly unknown[],
  issueId: string
) {
  if (candidates.length !== 1) return undefined
  const parsed = focusedAskSchema.safeParse(candidates[0])
  if (parsed.success && parsed.data.issueId === issueId) return parsed.data
  return undefined
}

/**
 * Derives a contextual, single-question fallback when the model omits or emits
 * a malformed ask_user call, preserving the issue's actual context instead of
 * collapsing to a vague generic prompt.
 */
export function buildFallbackQuestion(
  issue: { kind: "gap" | "conflict"; description: string },
  topicQuestion?: string
): string {
  const normalized = issue.description.replace(/\s+/gu, " ").trim()
  if (focusedQuestionSchema.safeParse({ question: normalized, choices: [] }).success) {
    return normalized
  }

  const firstQuestion = normalized.match(/^([^?？\r\n]+[?？])/u)?.[1]?.trim()
  if (
    firstQuestion &&
    focusedQuestionSchema.safeParse({ question: firstQuestion, choices: [] }).success
  ) {
    return firstQuestion
  }

  const statement = normalized.replace(/[?？.!,:;—–-]+$/gu, "").trim()
  if (statement) {
    const prefix =
      issue.kind === "conflict"
        ? "איך ליישב את הסתירה לגבי "
        : "מה צריך לקבוע לגבי "
    const maxBody = 220 - prefix.length - 1
    const body =
      statement.length > maxBody
        ? `${statement.slice(0, maxBody - 1).trim()}…`
        : statement
    const contextual = `${prefix}${body}?`
    if (
      focusedQuestionSchema.safeParse({ question: contextual, choices: [] }).success
    ) {
      return contextual
    }
  }

  if (
    topicQuestion &&
    focusedQuestionSchema.safeParse({ question: topicQuestion, choices: [] }).success
  ) {
    return topicQuestion
  }

  return issue.kind === "conflict"
    ? "איזה מהפרטים הסותרים צריך להחיל?"
    : "מה צריך לקבוע בנושא הפתוח?"
}
