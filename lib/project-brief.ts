import type { readProjectState } from "@/lib/project-state"

type ProjectFields = ReturnType<typeof readProjectState>["fields"]

export const PROJECT_BRIEF_TITLE = "מסמך הגדרת הפרויקט"

const sections = [
  { status: "confirmed", title: "פרטים שאושרו" },
  { status: "proposed", title: "הצעות והנחות לבדיקה" },
  { status: "open", title: "שאלות פתוחות" },
  { status: "not_applicable", title: "פרטים שאינם רלוונטיים" },
] as const

function escapeMarkdown(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/[\\`*_[\]<>|&~]/g, "\\$&")
        .replace(/^([#=+-]|\d+[.)])/, (prefix) =>
          prefix.replace(/[.#=+)-]$/, "\\$&")
        )
    )
    .join("\n")
}

export function buildProjectBrief({
  description,
  fields,
  openQuestions = [],
}: {
  description: string
  fields: ProjectFields
  openQuestions?: readonly string[]
}): string {
  const document = [`# ${PROJECT_BRIEF_TITLE}`]
  if (description.trim()) {
    document.push(`## תיאור הפרויקט\n\n${escapeMarkdown(description.trim())}`)
  }

  for (const { status, title } of sections) {
    const sectionFields = fields.filter((field) => field.status === status)
    const items = sectionFields.map(({ label, value }) => {
      const itemLabel = escapeMarkdown(label.replace(/\s+/g, " "))
      const itemValue = escapeMarkdown(value.replace(/\s+/g, " "))
      return `- **${itemLabel}** · ${itemValue}`
    })
    if (status === "open") {
      const recorded = new Set(
        sectionFields.flatMap(({ label, value }) => [
          label.trim(),
          value.trim(),
        ])
      )
      for (const question of new Set(
        openQuestions.map((text) => text.trim())
      )) {
        if (question && !recorded.has(question)) {
          items.push(`- ${escapeMarkdown(question.replace(/\s+/g, " "))}`)
        }
      }
    }
    if (items.length > 0) {
      document.push(`## ${title}\n\n${items.join("\n")}`)
    }
  }

  return `${document.join("\n\n")}\n`
}
