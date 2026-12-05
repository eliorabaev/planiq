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
    "Ask one focused question about the selected open issue. Use zero choices for free text or exactly three short distinct choices. Do not repeat the question in prose.",
  inputSchema: focusedAskSchema,
  outputSchema,
})

export function selectFocusedAsk(
  candidates: readonly unknown[],
  issueId: string,
  question: string
) {
  if (candidates.length !== 1) return undefined
  const parsed = focusedAskSchema.safeParse(candidates[0])
  if (
    parsed.success &&
    parsed.data.issueId === issueId &&
    parsed.data.questions[0].question === question
  )
    return parsed.data
}
