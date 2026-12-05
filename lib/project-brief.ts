import type { DiscoveryProfile } from "@/lib/domain-profiles"
import type {
  CanonicalProjectState,
  ProjectEvidence,
  ProjectIssue,
  readProjectState,
} from "@/lib/project-state"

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

const scopeTitles = {
  renovation: "היקף השיפוץ",
  software: "היקף התוכנה",
  organization: "היקף התהליך הארגוני",
  event: "היקף האירוע",
  generic: "היקף הפרויקט",
  mixed: "היקף הפרויקט המשולב",
} satisfies Record<DiscoveryProfile, string>

const detailTopics = new Map([
  ["site_constraints", "מגבלות באתר"],
  ["occupancy", "מגבלות באתר"],
  ["integrations", "אינטגרציות"],
  ["process_owner", "בעלי עניין ואחריות לתהליך"],
  ["venue", "דרישות מהמקום"],
])

const scopeTopics = new Set([
  "scope",
  "renovation_scope",
  "software_scope",
  "process_scope",
  "event_scope",
])

const acceptanceTitle = "קריטריוני קבלה"
const pendingTitle = "סוגיות פתוחות ונדחות"
const issueStatuses = {
  open: "פתוח",
  answered: "נענה",
  unknown: "לא ידוע",
  deferred: "נדחה להמשך",
  not_applicable: "לא רלוונטי",
  invalidated: "בוטל",
} satisfies Record<ProjectIssue["status"], string>

const evidenceTypes = {
  "user-text": "הודעת משתמש",
  "questionnaire-answer": "תשובה לשאלון",
  "document-block": "קטע ממסמך",
} satisfies Record<ProjectEvidence["type"], string>

function literalMarkdown(value: string, inTable = false) {
  return value
    .replace(/\s+/gu, " ")
    .trim()
    .split(" ")
    .map((word) => {
      // GFM also detects URLs after decoding entities. Code spans suppress that pass.
      if (/(?:https?:\/\/|www\.|@)/i.test(word)) {
        const ticks = Math.max(
          0,
          ...(word.match(/`+/g) ?? []).map(({ length }) => length)
        )
        const fence = "`".repeat(ticks + 1)
        const content = inTable ? word.replace(/\|/g, "\\|") : word
        return `${fence} ${content} ${fence}`
      }
      return word.replace(
        /[!-/:-@\[-`{-~]/g,
        (char) => `&#${char.charCodeAt(0)};`
      )
    })
    .join(" ")
}

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function evidenceLocator(entry: ProjectEvidence) {
  switch (entry.type) {
    case "user-text":
      return `${entry.messageId} / חלק ${entry.partIndex}`
    case "questionnaire-answer":
      return `${entry.messageId} / ${entry.toolCallId} / תשובה ${entry.answerIndex}`
    case "document-block":
      return `${entry.documentId} / ${entry.locator}`
  }
}

export type CanonicalBriefInput = {
  state: CanonicalProjectState
  profile: DiscoveryProfile
  description?: string
  pendingQuestions?: readonly string[]
}

type BriefRow = [id: string, status: string, detail: string, sources: string]

export function buildCanonicalProjectBrief({
  state,
  profile,
  description,
  pendingQuestions = [],
}: CanonicalBriefInput): string {
  const scopeTitle = scopeTitles[profile]
  const sections = new Map<string, BriefRow[]>(
    [
      scopeTitle,
      "מחוץ להיקף",
      acceptanceTitle,
      "בעלי עניין",
      "דרישות",
      ...new Set(detailTopics.values()),
      "מגבלות",
      "החלטות",
      pendingTitle,
    ].map((title) => [title, []])
  )
  const sectionFor = (topic: string) => {
    if (scopeTopics.has(topic)) return scopeTitle
    switch (topic) {
      case "exclusions":
        return "מחוץ להיקף"
      case "acceptance":
        return acceptanceTitle
      case "stakeholders":
        return "בעלי עניין"
      case "budget":
      case "schedule":
      case "constraints":
        return "מגבלות"
      case "decisions":
        return "החלטות"
      default:
        return detailTopics.get(topic)
    }
  }
  const linkedTopics = new Map<string, Set<string>>()
  for (const issue of state.issues) {
    if (issue.status === "invalidated" || !sectionFor(issue.topic)) continue
    for (const id of issue.dependsOnItemIds) {
      const topics = linkedTopics.get(id) ?? new Set<string>()
      topics.add(issue.topic)
      linkedTopics.set(id, topics)
    }
  }
  const evidence = new Map(state.evidence.map((entry) => [entry.id, entry]))
  const cited = new Set<string>()
  const cite = (ids: readonly string[]) =>
    [...new Set(ids)]
      .filter((id) => evidence.has(id))
      .sort()
      .map((id) => {
        cited.add(id)
        return `\`${id}\``
      })
      .join(", ")

  for (const item of [...state.items].sort(byId)) {
    if (item.status === "invalidated") continue
    const idTopic = item.id.startsWith("legacy:")
      ? item.id.split(":")[2]
      : item.id
    const topics = linkedTopics.get(item.id)
    const linkedTopic = topics?.size === 1 ? [...topics][0] : ""
    const section =
      sectionFor(idTopic) ??
      sectionFor(linkedTopic) ??
      "דרישות"
    const sources = cite(item.evidenceIds)
    const status = item.status === "confirmed"
      ? "אושר"
      : sources
        ? "מוצע · ממתין לאישור"
        : "הנחה ללא מקור · ממתינה לאישור"
    sections
      .get(section)
      ?.push([
        item.id,
        status,
        `${item.label} · ${item.value}`,
        sources,
      ])
  }

  const recordedQuestions = new Set<string>()
  for (const issue of [...state.issues].sort(byId)) {
    if (issue.status === "invalidated") continue
    const topicSection = sectionFor(issue.topic) ?? "דרישות"
    const outstanding =
      issue.status === "open" ||
      issue.status === "deferred" ||
      issue.status === "unknown"
    const legacyUnknown =
      issue.id.startsWith("legacy:") &&
      issue.status === "open" &&
      issue.evidenceIds.length > 0 &&
      !issue.decisionOperationId
    const status = legacyUnknown
      ? "לא ידוע · פתוח"
      : issueStatuses[issue.status]
    const kind = issue.kind === "conflict" ? "סתירה" : "שאלה"
    const question = `${kind} · ${issue.description}`
    const detail = issue.answer
      ? `${question} · ${issue.answer.value}`
      : question
    const row: BriefRow = [
      issue.id,
      status,
      detail,
      cite([...issue.evidenceIds, ...(issue.answer?.evidenceIds ?? [])]),
    ]
    if (outstanding) {
      recordedQuestions.add(issue.description.trim())
      sections
        .get(pendingTitle)
        ?.push([row[0], row[1], `${topicSection} · ${detail}`, row[3]])
    }
    if (!outstanding || topicSection === acceptanceTitle) {
      sections.get(topicSection)?.push(row)
    }
  }

  for (const question of new Set(pendingQuestions.map((text) => text.trim()))) {
    if (question && !recordedQuestions.has(question)) {
      sections.get(pendingTitle)?.push(["", "פתוח", question, ""])
    }
  }

  const document = [`# ${PROJECT_BRIEF_TITLE}`]
  if (description?.trim()) {
    document.push(`## תיאור הפרויקט\n\n${literalMarkdown(description)}`)
  }
  for (const [title, rows] of sections) {
    const heading = `## ${title}`
    if (rows.length) {
      document.push(
        [
          heading,
          "",
          "| מזהה | מצב | פרטים | מקורות |",
          "| --- | --- | --- | --- |",
          ...rows.map(([id, status, detail, sources]) => {
            const reference = id ? `\`${id}\`` : ""
            return `| ${reference} | ${literalMarkdown(status, true)} | ${literalMarkdown(detail, true)} | ${sources} |`
          }),
        ].join("\n")
      )
    } else if (title === acceptanceTitle || title === scopeTitle) {
      document.push(`${heading}\n\nטרם הוגדרו.`)
    }
  }
  if (cited.size) {
    const references = [...evidence.values()]
      .filter(({ id }) => cited.has(id))
      .sort(byId)
      .map(
        (entry) =>
          `- \`${entry.id}\` · ${evidenceTypes[entry.type]} · ${literalMarkdown(evidenceLocator(entry))}`
      )
    document.push(`## מקורות\n\n${references.join("\n")}`)
  }
  return `${document.join("\n\n")}\n`
}
