"use client"

import { type AskUserToolPart } from "@/tools"
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire"

export function QuestionCard({
  part,
  onAnswer,
}: {
  part: AskUserToolPart
  onAnswer: (
    toolCallId: string,
    answers: { question: string; answer: string }[]
  ) => void
}) {
  const questions = part.state === "input-available" ? part.input.questions : []

  return (
    <section
      aria-label="שאלת הבהרה"
      className="w-full rounded-lg border border-divider bg-card p-4 sm:p-5"
    >
      <p className="mb-3 text-sm font-semibold text-brand-red-dark">
        שאלת הבהרה
      </p>
      {questions.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          מכינים את השאלה הבאה…
        </p>
      ) : (
        <Questionnaire
          className="gap-4"
          key={part.toolCallId}
          defaultItem="q0"
          items={questions.map((question, index) => ({
            choices: question.choices.map((choice) => ({ value: choice })),
            name: `q${index}`,
            required: true,
          }))}
          onSubmit={(event) => {
            event.preventDefault()
            const formData = new FormData(event.currentTarget)
            onAnswer(
              part.toolCallId,
              questions.map((question, index) => ({
                question: question.question,
                answer: String(formData.get(`q${index}`) ?? ""),
              }))
            )
          }}
        >
          {questions.length > 1 && (
            <QuestionnaireProgress
              render={(props, { current, total }) => {
                const progress = `שאלה ${current} מתוך ${total}`
                return (
                  <div
                    {...props}
                    aria-label="התקדמות בשאלות"
                    aria-valuetext={progress}
                  >
                    {progress}
                  </div>
                )
              }}
            />
          )}
          {questions.map((question, index) => (
            <QuestionnaireItem key={index} name={`q${index}`} required>
              <QuestionnaireTitle
                dir="auto"
                className="text-xl leading-snug font-bold wrap-break-word sm:text-2xl"
              >
                {question.question}
              </QuestionnaireTitle>
              <QuestionnaireChoices>
                {question.choices.map((choice) => (
                  <QuestionnaireChoice
                    key={choice}
                    value={choice}
                    className="rounded-lg bg-background text-base hover:bg-muted"
                  >
                    {choice}
                  </QuestionnaireChoice>
                ))}
                <QuestionnaireInput
                  aria-label="תשובה אחרת"
                  placeholder="כתבו תשובה אחרת…"
                  className="rounded-lg border-input bg-background text-start md:text-base"
                  render={(props, { filled }) => (
                    <input {...props} dir={filled ? "auto" : "rtl"} />
                  )}
                />
              </QuestionnaireChoices>
              <QuestionnaireError>
                בחרו תשובה או כתבו תשובה משלכם כדי להמשיך.
              </QuestionnaireError>
            </QuestionnaireItem>
          ))}
          <QuestionnaireActions>
            <QuestionnairePrevious className="h-11 rounded-lg">
              הקודמת
            </QuestionnairePrevious>
            <QuestionnaireNext className="h-11 rounded-lg">
              הבאה
            </QuestionnaireNext>
            <QuestionnaireSubmit className="h-11 rounded-lg">
              שליחת תשובה
            </QuestionnaireSubmit>
          </QuestionnaireActions>
        </Questionnaire>
      )}
    </section>
  )
}
