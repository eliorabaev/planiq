import { ChevronDownIcon } from "lucide-react"
import Image from "next/image"

import type { readProjectState } from "@/lib/project-state"

type SummaryFields = ReturnType<typeof readProjectState>["fields"]

const statusLabels = {
  confirmed: "אושר",
  proposed: "הצעה לבדיקה",
  open: "טרם הוגדר",
  not_applicable: "לא רלוונטי",
} satisfies Record<SummaryFields[number]["status"], string>

export function ProjectSummary({
  fields,
  variant,
}: {
  fields: SummaryFields
  variant: "mobile" | "desktop"
}) {
  if (variant === "mobile") {
    return (
      <details className="group mt-2 rounded-md border border-divider bg-card lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          הצגת סיכום הפרויקט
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
          <SummaryBody fields={fields} />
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
      <SummaryBody fields={fields} />
    </aside>
  )
}

function SummaryBody({ fields }: { fields: SummaryFields }) {
  if (fields.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        פרטי הפרויקט יופיעו כאן במהלך השיחה.
      </p>
    )
  }

  const openCount = fields.filter(({ status }) => status === "open").length

  return (
    <>
      {openCount > 0 && (
        <p className="mb-2 text-sm font-semibold text-brand-red-dark">
          {openCount === 1 ? "נושא פתוח אחד" : `${openCount} נושאים פתוחים`}
        </p>
      )}
      <dl className="divide-y divide-divider border-y border-divider">
        {fields.map(({ key, label, status, value }) => (
          <div key={key} className="py-3">
            <dt className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <bdi className="min-w-0 font-semibold wrap-anywhere">{label}</bdi>
              <span className="text-xs font-medium text-muted-foreground">
                {statusLabels[status]}
              </span>
            </dt>
            <dd className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </>
  )
}
