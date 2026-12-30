import { ChevronDownIcon } from "lucide-react"
import Image from "next/image"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import type { ProjectIssue, readProjectState } from "@/lib/project-state"

type SummaryFields = ReturnType<typeof readProjectState>["fields"]
type SummaryProps = {
  fields: SummaryFields
  recentAnswers: readonly { id: string; text: string }[]
  issues: readonly ProjectIssue[]
  outstandingCount: number
  onReopen: (id: string) => void
  decisionItemIds: ReadonlyMap<string, string>
  disabled: boolean
  onDecision: (key: string, value?: string) => void
}

const issueStatusLabels = {
  open: "פתוח",
  unknown: "לא ידוע כרגע",
  deferred: "נדחה להמשך",
  answered: "נענה",
  not_applicable: "לא רלוונטי",
  invalidated: "לא בתוקף",
}

function issueCountLabel(count: number) {
  return count === 1 ? "נושא פתוח אחד" : `${count} נושאים פתוחים`
}

const statusLabels = {
  confirmed: "אושר",
  proposed: "דורש בירור",
  open: "טרם הוגדר",
  not_applicable: "לא רלוונטי",
} satisfies Record<SummaryFields[number]["status"], string>

export function ProjectSummary({
  variant,
  ...props
}: SummaryProps & { variant: "mobile" | "desktop" }) {
  if (variant === "mobile") {
    return (
      <details className="group mt-2 rounded-md border border-divider bg-card lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span>סיכום הפרויקט · {issueCountLabel(props.outstandingCount)}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 group-open:rotate-180"
          />
        </summary>
        <div
          role="region"
          aria-label="המידע שנאסף"
          tabIndex={0}
          className="max-h-[32svh] overflow-y-auto overscroll-contain border-t border-divider px-3 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <SummaryBody {...props} />
        </div>
      </details>
    )
  }

  return (
    <aside
      aria-labelledby="project-summary-title"
      tabIndex={0}
      className="hidden min-h-0 min-w-0 overflow-y-auto overscroll-contain border-s border-divider px-6 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:block"
    >
      <h2
        id="project-summary-title"
        className="mb-4 flex items-center gap-2 text-lg font-bold"
      >
        <Image
          src="/images/requirements-checklist.webp"
          alt=""
          width={24}
          height={24}
          className="shrink-0"
        />
        הגדרת הפרויקט
      </h2>
      <SummaryBody {...props} />
    </aside>
  )
}

function SummaryBody({
  fields,
  recentAnswers,
  issues,
  outstandingCount,
  onReopen,
  decisionItemIds,
  disabled,
  onDecision,
}: SummaryProps) {
  const [editing, setEditing] = useState<{ key: string; value: string }>()
  if (!fields.length && !issues.length && !recentAnswers.length) {
    return (
      <p className="text-sm text-muted-foreground">
        התשובות שלכם יופיעו כאן במהלך השיחה.
      </p>
    )
  }

  return (
    <>
      {recentAnswers.length > 0 && (
        <section className="mb-3">
          <h3 className="mb-2 text-sm font-semibold">תשובות אחרונות מהשיחה</h3>
          <ul className="divide-y divide-divider">
            {recentAnswers.map(({ id, text }) => (
              <li
                key={id}
                dir="auto"
                className="py-2 text-sm wrap-anywhere whitespace-pre-wrap"
              >
                {text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {issues.length > 0 && (
        <section className="mb-3">
          <h3 className="mb-2 text-sm font-semibold text-brand-red-dark">
            {issueCountLabel(outstandingCount)}
          </h3>
          <ul className="divide-y divide-divider">
            {issues.map(({ id, description, status, answer }) => (
              <li key={id} className="min-w-0 py-2 text-sm wrap-anywhere">
                <span dir="auto">{description}</span>
                {answer && <p dir="auto">{answer.value}</p>}
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="text-muted-foreground">
                    {issueStatusLabels[status]}
                  </span>
                  {status !== "open" && status !== "invalidated" && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11"
                      disabled={disabled}
                      onClick={() => onReopen(id)}
                    >
                      לחזור לשאלה
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {fields.length > 0 && (
        <dl className="divide-y divide-divider border-y border-divider">
          {fields.map(({ key, label, status, value, basis }) => (
            <div key={key} className="py-3">
              <dt className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <bdi className="min-w-0 font-semibold wrap-anywhere">
                  {label}
                </bdi>
                {(status !== "proposed" || basis !== "stated") && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {statusLabels[status]}
                  </span>
                )}
              </dt>
              <dd className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap">
                <bdi>{value}</bdi>
                {decisionItemIds.has(key) &&
                  (editing?.key === key ? (
                    <form
                      className="mt-2 space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        if (!editing.value.trim() || disabled) return
                        onDecision(key, editing.value.trim())
                        setEditing(undefined)
                      }}
                    >
                      <label className="block">
                        תיקון הפרט
                        <input
                          dir="auto"
                          className="mt-1 min-h-11 w-full rounded-md border border-divider bg-background px-2"
                          value={editing.value}
                          required
                          maxLength={600}
                          disabled={disabled}
                          onChange={(event) =>
                            setEditing({ key, value: event.target.value })
                          }
                        />
                      </label>
                      <Button
                        type="submit"
                        disabled={disabled || !editing.value.trim()}
                      >
                        שמירת תיקון
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setEditing(undefined)}
                      >
                        ביטול
                      </Button>
                    </form>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {status === "proposed" && basis !== "stated" && (
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`אישור: ${label}`}
                          disabled={disabled}
                          onClick={() => onDecision(key)}
                        >
                          אישור
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`תיקון: ${label}`}
                        disabled={disabled}
                        onClick={() => setEditing({ key, value })}
                      >
                        תיקון
                      </Button>
                    </div>
                  ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
