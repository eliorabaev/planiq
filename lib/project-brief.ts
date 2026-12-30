import type { DiscoveryProfile } from "@/lib/domain-profiles"
import type {
  CanonicalProjectState,
  ProjectIssue,
  readProjectState,
} from "@/lib/project-state"

type ProjectFields = ReturnType<typeof readProjectState>["fields"]

/** Default top-level document heading for PlanIQ project briefs. */
export const PROJECT_BRIEF_TITLE = "מסמך הגדרת הפרויקט"

const legacySections = [
  { status: "confirmed", title: "פרטים שאושרו" },
  { status: "proposed", title: "הצעות והנחות לבדיקה" },
  { status: "open", title: "שאלות פתוחות" },
  { status: "not_applicable", title: "פרטים שאינם רלוונטיים" },
] as const

function escapeLegacyMarkdown(text: string) {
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

/**
 * Renders the legacy Phase 1 flat-field project brief for backward-compatible
 * transcripts and baseline fixtures.
 */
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
    document.push(
      `## תיאור הפרויקט\n\n${escapeLegacyMarkdown(description.trim())}`
    )
  }

  for (const { status, title } of legacySections) {
    const sectionFields = fields.filter((field) => field.status === status)
    const items = sectionFields.map(({ label, value }) => {
      const itemLabel = escapeLegacyMarkdown(label.replace(/\s+/g, " "))
      const itemValue = escapeLegacyMarkdown(value.replace(/\s+/g, " "))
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
          items.push(`- ${escapeLegacyMarkdown(question.replace(/\s+/g, " "))}`)
        }
      }
    }
    if (items.length > 0) {
      document.push(`## ${title}\n\n${items.join("\n")}`)
    }
  }

  return `${document.join("\n\n")}\n`
}

/** Internal reference linking a rendered statement to canonical project state. */
export type BriefSourceRef =
  | { kind: "description" }
  | { kind: "item"; id: string }
  | { kind: "issue"; id: string }
  | { kind: "pending-question"; index: number }

/** Canonical authority or lifecycle status preserved internally for traceability. */
export type BriefEntryStatus =
  | "confirmed"
  | "proposed"
  | "conflict"
  | "open"
  | "unknown"
  | "deferred"
  | "not_applicable"

/** Single normalized canonical record shared by deterministic rendering and AI synthesis. */
export type CanonicalFact = {
  key: string
  authority: BriefEntryStatus | "context" | "stated"
  sourceRef: BriefSourceRef
  evidenceIds: readonly string[]
  quotes: readonly string[]
  grounded: boolean
  basis?: "stated" | "interpretation"
  topic?: string
  label?: string
  question?: string
  text: string
}

/** Shared canonical projection consumed by both deterministic and AI brief builders. */
export type CanonicalBriefProjection = {
  facts: readonly CanonicalFact[]
  byKey: ReadonlyMap<string, CanonicalFact>
  linkedTopics: ReadonlyMap<string, ReadonlySet<string>>
}

/** Internal traceability entry omitted from client-facing Markdown output. */
export type BriefTraceEntry = {
  humanId?: string
  sectionTitle: string
  text: string
  status: CanonicalFact["authority"]
  sourceRefs: readonly BriefSourceRef[]
  evidenceIds: readonly string[]
}

/** Logical section kind for human-friendly IDs and ordering. */
export type BriefSectionKind =
  | "objectives"
  | "scope"
  | "exclusions"
  | "stakeholders"
  | "requirements"
  | "integrations"
  | "constraints"
  | "acceptance"
  | "domain"

/** Structured entry inside a specification section. */
export type BriefEntry = {
  label?: string
  text: string
  grounded?: boolean
  authority?: "context" | "stated" | "proposed"
  status?: Exclude<BriefEntryStatus, "confirmed" | "proposed">
  sourceRefs: readonly BriefSourceRef[]
  evidenceIds: readonly string[]
}

/** Domain-adaptive specification section. */
export type BriefSection = {
  kind: BriefSectionKind
  title: string
  layout: "list" | "table"
  emptyNotice?: string
  entries: BriefEntry[]
}

/** Intermediate brief model rendered into client-facing Hebrew Markdown. */
export type StructuredProjectBrief = {
  title?: string
  completenessNote?: string
  background: BriefEntry[]
  sections: BriefSection[]
  proposals: BriefEntry[]
  unresolvedDecisions: BriefEntry[]
  notApplicableDecisions: BriefEntry[]
}

/** Input contract for building a brief from canonical project state. */
export type CanonicalBriefInput = {
  state: CanonicalProjectState
  profile: DiscoveryProfile
  description?: string
  pendingQuestions?: readonly string[]
}

/** Rendered client-facing Markdown paired with internal traceability metadata. */
export type ProjectBriefArtifact = {
  markdown: string
  mode: "deterministic" | "ai"
  fallback: boolean
  fallbackReason?: string
  traceability: readonly BriefTraceEntry[]
}

const scopeTitles: Record<DiscoveryProfile, string> = {
  renovation: "היקף השיפוץ",
  software: "היקף המערכת בגרסה הראשונה",
  organization: "היקף השינוי בתהליך הארגוני",
  event: "היקף האירוע",
  generic: "היקף הפרויקט",
  mixed: "היקף הפרויקט המשולב",
}

const requirementsTitles: Record<DiscoveryProfile, string> = {
  renovation: "דרישות השיפוץ",
  software: "דרישות פונקציונליות",
  organization: "דרישות מהתהליך",
  event: "דרישות האירוע",
  generic: "דרישות הפרויקט",
  mixed: "דרישות הפרויקט",
}

const topicMeta: Record<
  string,
  { kind: BriefSectionKind; title?: string; label: string }
> = {
  scope: { kind: "scope", label: "תכולה מרכזית" },
  renovation_scope: { kind: "scope", label: "חללים ועבודות כלולים" },
  software_scope: { kind: "scope", label: "יכולת מרכזית בגרסה הראשונה" },
  process_scope: { kind: "scope", label: "חלק התהליך לשינוי" },
  event_scope: { kind: "scope", label: "קהל יעד והיקף משתתפים" },
  exclusions: { kind: "exclusions", title: "מחוץ להיקף", label: "מחוץ להיקף" },
  acceptance: {
    kind: "acceptance",
    title: "קריטריוני קבלה",
    label: "קריטריון קבלה",
  },
  stakeholders: {
    kind: "stakeholders",
    title: "בעלי עניין ואחריות",
    label: "בעלי עניין",
  },
  process_owner: {
    kind: "stakeholders",
    title: "בעלי עניין ואחריות",
    label: "בעל התהליך ואחריות אישור",
  },
  integrations: {
    kind: "integrations",
    title: "אינטגרציות ומערכות חיצוניות",
    label: "חיבור למערכת חיצונית",
  },
  site_constraints: {
    kind: "domain",
    title: "תנאי עבודה ומגבלות באתר",
    label: "מגבלות באתר",
  },
  occupancy: {
    kind: "domain",
    title: "תנאי עבודה ומגבלות באתר",
    label: "מגורים בזמן העבודות",
  },
  venue: {
    kind: "domain",
    title: "דרישות מהמקום",
    label: "דרישות מהמקום",
  },
  budget: { kind: "constraints", title: "אילוצים ומגבלות", label: "תקציב" },
  schedule: {
    kind: "constraints",
    title: "אילוצים ומגבלות",
    label: "מועד יעד",
  },
  constraints: {
    kind: "constraints",
    title: "אילוצים ומגבלות",
    label: "אילוץ",
  },
  decisions: {
    kind: "domain",
    title: "החלטות שאושרו",
    label: "החלטה",
  },
}

const unresolvedLabels: Record<
  Exclude<BriefEntryStatus, "confirmed" | "proposed" | "not_applicable">,
  string
> = {
  conflict: "סתירה הדורשת הכרעה",
  open: "פתוח לבירור",
  unknown: "טרם ידוע",
  deferred: "נדחה להמשך",
}

const idPrefixes: Partial<Record<BriefSectionKind, string>> = {
  objectives: "OBJ",
  requirements: "REQ",
  integrations: "INT",
  acceptance: "AC",
}

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function isLegacyUnknownIssue(issue: ProjectIssue) {
  return (
    issue.id.startsWith("legacy:") &&
    issue.status === "open" &&
    issue.evidenceIds.length > 0 &&
    !issue.decisionOperationId
  )
}

function activeProjectDescription({
  state,
  description: rawDescription,
}: Pick<CanonicalBriefInput, "state" | "description">) {
  const description = rawDescription?.trim() ?? ""
  if (!description) return ""
  const hasSupersededOpeningClaim =
    state.journal.some(({ operation }) => operation.type === "discovery") &&
    state.items.some((item) => {
      if (item.status !== "invalidated") return false
      return item.evidenceIds.some((id) => {
        const evidence = state.evidence.find((entry) => entry.id === id)
        return (
          evidence?.type === "user-text" &&
          evidence.messageId === state.projectId &&
          description.includes(evidence.quote)
        )
      })
    })
  return hasSupersededOpeningClaim ? "" : description
}

function stripQuestionBoilerplate(text: string) {
  return (
    text
      .replace(/\s+/gu, " ")
      .trim()
      .replace(/^[^.!?]{0,120},\s*כעת\s+/u, "")
      .replace(
        /^(?:כעת\s+)?(?:נדרש|צריך|יש)\s+(?:לאפיין|להגדיר|לברר|לקבוע)\s+(?:את\s+)?/u,
        ""
      )
      .replace(
        /^(?:האם\s+(?:נדרש|נדרשת|יש\s+צורך\s+ב)|איך\s+(?:תנוהל|ייקבע|תתבצע))\s+/u,
        ""
      )
      .replace(/[?؟.]+$/u, "")
      .trim() || text.trim()
  )
}

function deriveProjectTitle(description?: string) {
  const firstSentence = (description ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .split(/[.!?\n]/u)[0]
    ?.trim()
  if (!firstSentence) return undefined
  const subject = firstSentence
    .replace(
      /^(?:אני|אנחנו|אנו)\s+(?:רוצה|רוצים|מתכנן|מתכננת|מתכננים|מבקש|מבקשים)\s+(?:לפתח|לבנות|להקים|לתכנן|לשפץ|ליצור|לערוך)?\s*/u,
      ""
    )
    .replace(/\s+לעסק\s+שלי$/u, "")
    .trim()
  if (!subject || subject.length < 4) return undefined
  const bounded =
    subject.length > 65 ? `${subject.slice(0, 62).trim()}…` : subject
  return `אפיון ${bounded}`
}

function resolveSection(topic: string, profile: DiscoveryProfile) {
  const meta = topicMeta[topic]
  if (!meta) {
    return {
      kind: "requirements" as BriefSectionKind,
      title: requirementsTitles[profile],
      label: undefined,
    }
  }
  return {
    kind: meta.kind,
    title: meta.kind === "scope" ? scopeTitles[profile] : meta.title!,
    label: meta.label,
  }
}

function resolveFactSection(fact: CanonicalFact, profile: DiscoveryProfile) {
  const section = resolveSection(fact.topic ?? "", profile)
  if (section.title !== requirementsTitles[profile] || !fact.label)
    return section
  if (/שעות\s+(?:פעילות|פתיחה|סגירה)|הפסקת\s+צהריים/u.test(fact.label)) {
    return { ...section, title: "שעות פעילות" }
  }
  if (/(?:מחיר|תספורת|משך\s+(?:זמן|שירות))|^שירות\s/u.test(fact.label)) {
    return { ...section, title: "שירותים ומחירים" }
  }
  return section
}

/**
 * Escapes Markdown syntax and raw HTML hazards while preserving natural Hebrew
 * and English punctuation without HTML-entity noise.
 */
export function escapeClientMarkdown(
  value: string,
  options: { inTable?: boolean; blockStart?: boolean } = {}
): string {
  const { inTable = false, blockStart = false } = options
  const normalized = value.replace(/\r?\n/gu, " ").replace(/\s+/gu, " ").trim()
  if (!normalized) return ""

  const escaped = normalized
    .split(" ")
    .map((word) => {
      // GFM autolinks URLs/emails even after backslash escapes; code spans suppress autolinking.
      if (/(?:https?:\/\/|www\.|@)/iu.test(word)) {
        const ticks = Math.max(
          0,
          ...(word.match(/`+/gu) ?? []).map(({ length }) => length)
        )
        const fence = "`".repeat(ticks + 1)
        const content = inTable ? word.replace(/\|/gu, "\\|") : word
        return `${fence} ${content} ${fence}`
      }
      return word.replace(
        inTable ? /[\\`*_[\]<>~|]/gu : /[\\`*_[\]<>~]/gu,
        (char) => `\\${char}`
      )
    })
    .join(" ")

  if (!blockStart) return escaped
  return escaped.replace(/^([#>=+-]|\d+[.)])(?=\s|$)/u, (prefix) =>
    prefix.replace(/[.#>=+-]$/u, (char) => `\\${char}`)
  )
}

/**
 * Projects canonical project state into one normalized, authority-tagged list
 * of facts shared by deterministic rendering and AI brief synthesis.
 */
export function projectBriefFacts({
  state,
  description,
  pendingQuestions = [],
}: CanonicalBriefInput): CanonicalBriefProjection {
  const evidenceById = new Map(state.evidence.map((entry) => [entry.id, entry]))
  const filterEvidence = (ids: readonly string[]) =>
    [...new Set(ids)].filter((id) => evidenceById.has(id)).sort()
  const quotesFor = (ids: readonly string[]) =>
    ids
      .map((id) => evidenceById.get(id)?.quote?.trim())
      .filter((quote): quote is string => Boolean(quote))

  const linkedTopics = new Map<string, Set<string>>()
  for (const issue of state.issues) {
    if (issue.status === "invalidated") continue
    for (const id of issue.dependsOnItemIds) {
      const set = linkedTopics.get(id) ?? new Set<string>()
      set.add(issue.topic)
      linkedTopics.set(id, set)
    }
  }

  const facts: CanonicalFact[] = []
  const byKey = new Map<string, CanonicalFact>()
  const push = (fact: CanonicalFact) => {
    facts.push(fact)
    byKey.set(fact.key, fact)
  }

  const trimmedDescription = activeProjectDescription({ state, description })
  if (trimmedDescription) {
    push({
      key: "D0",
      authority: "context",
      sourceRef: { kind: "description" },
      evidenceIds: [],
      quotes: [],
      grounded: true,
      text: trimmedDescription,
    })
  }

  let itemIdx = 0
  for (const item of [...state.items].sort(byId)) {
    if (item.status === "invalidated") continue
    const evidenceIds = filterEvidence(item.evidenceIds)
    const idTopic = item.id.startsWith("legacy:")
      ? item.id.split(":")[2]
      : item.id
    const linked = linkedTopics.get(item.id)
    const topic =
      idTopic in topicMeta
        ? idTopic
        : linked?.size === 1
          ? [...linked][0]
          : idTopic
    push({
      key: `I${++itemIdx}`,
      authority: item.status === "confirmed" ? "confirmed" : "proposed",
      sourceRef: { kind: "item", id: item.id },
      evidenceIds,
      // Discovery values are already atomic. The original evidence remains in
      // state for traceability and can include the text of a superseded value.
      quotes: item.basis ? [] : quotesFor(evidenceIds),
      grounded: evidenceIds.length > 0,
      basis: item.basis,
      topic,
      label: item.label,
      text: item.value,
    })
  }

  const discoveryIssueIds = new Set(
    state.journal.flatMap(({ operation }) =>
      operation.type === "discovery" ? operation.issues.map(({ id }) => id) : []
    )
  )
  const recordedQuestions = new Set<string>()
  let issueIdx = 0
  for (const issue of [...state.issues].sort(byId)) {
    if (issue.status === "invalidated") continue
    const evidenceIds = filterEvidence([
      ...issue.evidenceIds,
      ...(issue.answer?.evidenceIds ?? []),
    ])
    const discoveryIssue = discoveryIssueIds.has(issue.id)
    const quotes = discoveryIssue ? [] : quotesFor(evidenceIds)
    const key = `Q${++issueIdx}`

    if (issue.status === "not_applicable") {
      push({
        key,
        authority: "not_applicable",
        sourceRef: { kind: "issue", id: issue.id },
        evidenceIds,
        quotes,
        grounded: true,
        topic: issue.topic,
        question: issue.description,
        text: stripQuestionBoilerplate(issue.description),
      })
      continue
    }

    if (issue.status === "answered") {
      // Modern replies contribute evidence to atomic items. Historical
      // transcripts can still display their directly stated issue answers.
      if (discoveryIssue || !issue.answer) continue
      push({
        key,
        authority: "stated",
        sourceRef: { kind: "issue", id: issue.id },
        evidenceIds,
        quotes,
        grounded: true,
        topic: issue.topic,
        question: issue.description,
        text: issue.answer.value.trim(),
      })
      continue
    }

    const authority: Exclude<
      BriefEntryStatus,
      "confirmed" | "proposed" | "not_applicable"
    > =
      issue.kind === "conflict"
        ? "conflict"
        : isLegacyUnknownIssue(issue)
          ? "unknown"
          : issue.status === "deferred" || issue.status === "unknown"
            ? issue.status
            : "open"
    recordedQuestions.add(issue.description.trim())
    push({
      key,
      authority,
      sourceRef: { kind: "issue", id: issue.id },
      evidenceIds,
      quotes,
      grounded: true,
      topic: issue.topic,
      question: issue.description,
      text: issue.description.trim(),
    })
  }

  const seenPending = new Set<string>()
  let pendingIdx = 0
  pendingQuestions.forEach((raw, index) => {
    const question = raw.trim()
    if (
      !question ||
      recordedQuestions.has(question) ||
      seenPending.has(question)
    ) {
      return
    }
    seenPending.add(question)
    push({
      key: `P${++pendingIdx}`,
      authority: "open",
      sourceRef: { kind: "pending-question", index },
      evidenceIds: [],
      quotes: [],
      grounded: true,
      topic: "open_question",
      question,
      text: question,
    })
  })

  return { facts, byKey, linkedTopics }
}

/**
 * Converts a canonical fact into its deterministic brief entry representation.
 */
export function deterministicEntryForFact(
  fact: CanonicalFact,
  profile: DiscoveryProfile
): BriefEntry {
  const topicLabel = fact.topic
    ? (topicMeta[fact.topic]?.label ??
      resolveSection(fact.topic, profile).title)
    : undefined
  if (fact.authority === "proposed") {
    if (fact.basis === "stated" && fact.grounded) {
      return {
        label: fact.label === fact.text ? undefined : fact.label,
        text: fact.text,
        authority: "proposed",
        grounded: true,
        sourceRefs: [fact.sourceRef],
        evidenceIds: fact.evidenceIds,
      }
    }
    const statement =
      fact.label && fact.label !== fact.text
        ? `${fact.label}: ${fact.text}`
        : fact.text
    return {
      text: statement,
      grounded: fact.grounded,
      sourceRefs: [fact.sourceRef],
      evidenceIds: fact.evidenceIds,
    }
  }
  if (fact.authority === "context") {
    return {
      text: fact.text,
      authority: "context",
      sourceRefs: [fact.sourceRef],
      evidenceIds: fact.evidenceIds,
    }
  }
  if (fact.authority !== "confirmed" && fact.authority !== "stated") {
    return {
      label:
        fact.sourceRef.kind === "pending-question" ? "המשך אפיון" : topicLabel,
      text: fact.text,
      status: fact.authority,
      sourceRefs: [fact.sourceRef],
      evidenceIds: fact.evidenceIds,
    }
  }
  return {
    label:
      fact.label ??
      (fact.topic ? topicMeta[fact.topic]?.label : undefined) ??
      (fact.question ? stripQuestionBoilerplate(fact.question) : undefined),
    text: fact.text,
    authority: fact.authority === "stated" ? "stated" : undefined,
    sourceRefs: [fact.sourceRef],
    evidenceIds: fact.evidenceIds,
  }
}

/**
 * Builds an explicit Hebrew completeness note whenever critical specification
 * elements remain missing or unconfirmed.
 */
export function buildCompletenessNote({
  hasAcceptanceCriteria,
  hasBusinessObjective,
  unresolvedCount,
  proposalCount,
  facts,
}: {
  hasAcceptanceCriteria: boolean
  hasBusinessObjective: boolean
  unresolvedCount: number
  proposalCount: number
  facts: readonly CanonicalFact[]
}): string | undefined {
  const gaps: string[] = []
  const knownCount = facts.filter(
    ({ authority, basis }) =>
      authority === "confirmed" ||
      authority === "stated" ||
      (authority === "proposed" && basis === "stated")
  ).length
  if (knownCount <= 2) gaps.push("חלק ניכר מדרישות הפרויקט טרם הוגדר")
  if (!hasAcceptanceCriteria) {
    gaps.push(
      hasBusinessObjective
        ? "טרם הוגדרו קריטריוני קבלה מפורטים (הוגדר יעד הצלחה בלבד)"
        : "טרם הוגדרו קריטריוני קבלה"
    )
  }
  if (proposalCount > 0) gaps.push("קיימות הצעות מהאפיון שטרם אושרו")
  if (unresolvedCount > 0) gaps.push("נותרו החלטות ונושאים פתוחים לבירור")
  return gaps.length
    ? `המידע שנאסף עד כה אינו מספיק לאפיון מלא ומוכן לביצוע: ${gaps.join("; ")}.`
    : undefined
}

const businessMetricHint =
  /(?:לקוחות|מכירות|הכנסות|שיחות\s+טלפון|מההשקה|בתוך\s+(?:חודש|רבעון|שנה)|שביעות\s+רצון|\b(?:kpi|roi)\b)/iu

/**
 * Deterministically organizes canonical project facts into a domain-adaptive
 * `StructuredProjectBrief` (also used as the fallback when AI synthesis is unavailable).
 */
export function buildDeterministicStructuredBrief(
  input: CanonicalBriefInput,
  projection = projectBriefFacts(input)
): StructuredProjectBrief {
  const { profile } = input
  const sectionMap = new Map<string, BriefSection>()
  const sectionFor = (kind: BriefSectionKind, title: string) => {
    const mapKey = `${kind}:${title}`
    let section = sectionMap.get(mapKey)
    if (!section) {
      section = {
        kind,
        title,
        layout: kind === "constraints" ? "table" : "list",
        entries: [],
      }
      sectionMap.set(mapKey, section)
    }
    return section
  }

  const background: BriefEntry[] = []
  const proposals: BriefEntry[] = []
  const unresolvedDecisions: BriefEntry[] = []
  const notApplicableDecisions: BriefEntry[] = []
  let hasBusinessObjective = false
  let hasAcceptanceCriteria = false

  for (const fact of projection.facts) {
    if (fact.authority === "context") {
      background.push(deterministicEntryForFact(fact, profile))
      continue
    }
    if (
      fact.authority === "proposed" &&
      (fact.basis !== "stated" || !fact.grounded)
    ) {
      proposals.push(deterministicEntryForFact(fact, profile))
      continue
    }
    if (fact.authority === "not_applicable") {
      notApplicableDecisions.push(deterministicEntryForFact(fact, profile))
      continue
    }
    if (
      fact.authority !== "confirmed" &&
      fact.authority !== "stated" &&
      fact.authority !== "proposed"
    ) {
      unresolvedDecisions.push(deterministicEntryForFact(fact, profile))
      continue
    }

    if (
      fact.sourceRef.kind === "issue" &&
      fact.topic === "acceptance" &&
      businessMetricHint.test(fact.text)
    ) {
      hasBusinessObjective = true
      const title =
        profile === "software" || profile === "organization"
          ? "יעדים עסקיים ומדדי הצלחה"
          : "מטרות ומדדי הצלחה"
      const entry = deterministicEntryForFact(fact, profile)
      sectionFor("objectives", title).entries.push({
        ...entry,
        label: undefined,
      })
      continue
    }

    const { kind, title } = resolveFactSection(fact, profile)
    if (kind === "acceptance") hasAcceptanceCriteria = true
    sectionFor(kind, title).entries.push(
      deterministicEntryForFact(fact, profile)
    )
  }

  const sectionOrder: BriefSectionKind[] = [
    "objectives",
    "scope",
    "exclusions",
    "stakeholders",
    "requirements",
    "integrations",
    "domain",
    "constraints",
    "acceptance",
  ]
  const sections = sectionOrder.flatMap((kind) =>
    [...sectionMap.values()].filter(
      (section) => section.kind === kind && section.entries.length > 0
    )
  )

  if (!sections.some((section) => section.kind === "scope")) {
    sections.unshift({
      kind: "scope",
      title: scopeTitles[profile],
      layout: "list",
      emptyNotice: "טרם הוגדר היקף מפורט לפרויקט.",
      entries: [],
    })
  }
  if (!hasAcceptanceCriteria) {
    sections.push({
      kind: "acceptance",
      title: "קריטריוני קבלה",
      layout: "list",
      emptyNotice: hasBusinessObjective
        ? "טרם הוגדרו קריטריוני קבלה פונקציונליים מפורטים. מדד ההצלחה שצוין מופיע בסעיף היעדים ומדדי ההצלחה."
        : "טרם הוגדרו קריטריוני קבלה לפרויקט.",
      entries: [],
    })
  }

  return {
    title: deriveProjectTitle(activeProjectDescription(input)),
    completenessNote: buildCompletenessNote({
      hasAcceptanceCriteria,
      hasBusinessObjective,
      unresolvedCount: unresolvedDecisions.length,
      proposalCount: proposals.length,
      facts: projection.facts,
    }),
    background,
    sections,
    proposals,
    unresolvedDecisions,
    notApplicableDecisions,
  }
}

/**
 * Renders a `StructuredProjectBrief` into clean, client-facing Hebrew Markdown
 * while recording internal traceability separately.
 */
export function renderStructuredBrief(
  spec: StructuredProjectBrief,
  meta: {
    mode: "deterministic" | "ai"
    fallback: boolean
    fallbackReason?: string
  }
): ProjectBriefArtifact {
  const traceability: BriefTraceEntry[] = []
  const headingTitle = spec.title?.trim()
    ? escapeClientMarkdown(spec.title)
    : PROJECT_BRIEF_TITLE
  const blocks: string[] = [`# ${headingTitle}`]
  const counters = new Map<string, number>()
  const nextId = (prefix: string) => {
    const count = (counters.get(prefix) ?? 0) + 1
    counters.set(prefix, count)
    return `${prefix}-${String(count).padStart(2, "0")}`
  }

  const bgLines: string[] = []
  for (const entry of spec.background) {
    const text = escapeClientMarkdown(entry.text, { blockStart: true })
    if (!text) continue
    bgLines.push(text)
    traceability.push({
      sectionTitle: "רקע ומטרת הפרויקט",
      text: entry.text,
      status: entry.authority ?? "confirmed",
      sourceRefs: entry.sourceRefs,
      evidenceIds: entry.evidenceIds,
    })
  }
  if (spec.completenessNote?.trim()) {
    bgLines.push(
      `**הערת שלמות:** ${escapeClientMarkdown(spec.completenessNote)}`
    )
  }
  if (bgLines.length) {
    blocks.push(`## רקע ומטרת הפרויקט\n\n${bgLines.join("\n\n")}`)
  }

  for (const section of spec.sections) {
    const parts = [`## ${escapeClientMarkdown(section.title)}`]
    if (section.entries.length === 0) {
      if (section.emptyNotice?.trim()) {
        parts.push(
          escapeClientMarkdown(section.emptyNotice, { blockStart: true })
        )
        blocks.push(parts.join("\n\n"))
      }
      continue
    }

    const prefix = idPrefixes[section.kind]
    if (section.layout === "table") {
      const hasLabels = section.entries.some((entry) => entry.label?.trim())
      const rows = section.entries.map((entry) => {
        const humanId = prefix ? nextId(prefix) : undefined
        traceability.push({
          humanId,
          sectionTitle: section.title,
          text: entry.label ? `${entry.label}: ${entry.text}` : entry.text,
          status: entry.authority ?? "confirmed",
          sourceRefs: entry.sourceRefs,
          evidenceIds: entry.evidenceIds,
        })
        const detail = escapeClientMarkdown(entry.text, { inTable: true })
        return hasLabels
          ? `| ${escapeClientMarkdown(entry.label ?? "פרט", { inTable: true })} | ${detail} |`
          : `| ${detail} |`
      })
      parts.push(
        `${hasLabels ? "| היבט | פירוט |\n| --- | --- |" : "| פירוט |\n| --- |"}\n${rows.join("\n")}`
      )
    } else {
      const lines = section.entries.map((entry) => {
        const humanId = prefix ? nextId(prefix) : undefined
        traceability.push({
          humanId,
          sectionTitle: section.title,
          text: entry.label ? `${entry.label}: ${entry.text}` : entry.text,
          status: entry.authority ?? "confirmed",
          sourceRefs: entry.sourceRefs,
          evidenceIds: entry.evidenceIds,
        })
        const detail = escapeClientMarkdown(entry.text)
        const label = entry.label?.trim()
          ? escapeClientMarkdown(entry.label)
          : ""
        if (humanId && entry.authority !== "proposed") {
          return `- **${label ? `${humanId} · ${label}` : humanId}:** ${detail}`
        }
        if (label) return `- **${label}:** ${detail}`
        return `- ${detail}`
      })
      parts.push(lines.join("\n"))
    }
    blocks.push(parts.join("\n\n"))
  }

  if (spec.proposals.length) {
    const title = "פרטים לבדיקה"
    const lines = spec.proposals.map((entry) => {
      const humanId = nextId("PROP")
      traceability.push({
        humanId,
        sectionTitle: title,
        text: entry.text,
        status: "proposed",
        sourceRefs: entry.sourceRefs,
        evidenceIds: entry.evidenceIds,
      })
      const detail = escapeClientMarkdown(
        entry.label ? `${entry.label}: ${entry.text}` : entry.text
      )
      return entry.grounded === false ? `- ${detail} (הנחה)` : `- ${detail}`
    })
    blocks.push(`## ${title}\n\n${lines.join("\n")}`)
  }

  if (spec.unresolvedDecisions.length) {
    const title = "החלטות פתוחות ונושאים לבירור"
    const hasTopic = spec.unresolvedDecisions.some((entry) =>
      entry.label?.trim()
    )
    const rows = spec.unresolvedDecisions.map((entry) => {
      const humanId = nextId("DEC")
      const status = entry.status ?? "open"
      const statusLabel =
        status === "not_applicable" ? "לא רלוונטי" : unresolvedLabels[status]
      traceability.push({
        humanId,
        sectionTitle: title,
        text: entry.text,
        status,
        sourceRefs: entry.sourceRefs,
        evidenceIds: entry.evidenceIds,
      })
      const detail = escapeClientMarkdown(entry.text, { inTable: true })
      return hasTopic
        ? `| ${humanId} | ${statusLabel} | ${escapeClientMarkdown(entry.label ?? "כללי", { inTable: true })} | ${detail} |`
        : `| ${humanId} | ${statusLabel} | ${detail} |`
    })
    const header = hasTopic
      ? "| מזהה | מצב | נושא | פירוט |\n| --- | --- | --- | --- |"
      : "| מזהה | מצב | פירוט |\n| --- | --- |"
    blocks.push(`## ${title}\n\n${header}\n${rows.join("\n")}`)
  }

  if (spec.notApplicableDecisions.length) {
    const title = "נושאים שסומנו כלא רלוונטיים"
    const lines = spec.notApplicableDecisions.map((entry) => {
      traceability.push({
        sectionTitle: title,
        text: entry.text,
        status: "not_applicable",
        sourceRefs: entry.sourceRefs,
        evidenceIds: entry.evidenceIds,
      })
      return `- ${escapeClientMarkdown(entry.text)}`
    })
    blocks.push(
      `## ${title}\n\nהנושאים הבאים הוחרגו במפורש במהלך האפיון:\n\n${lines.join("\n")}`
    )
  }

  return {
    markdown: `${blocks.join("\n\n")}\n`,
    ...meta,
    traceability,
  }
}

/**
 * Deterministically builds both the client-facing Markdown specification and
 * its internal traceability records from canonical project state.
 */
export function buildCanonicalProjectBriefArtifact(
  input: CanonicalBriefInput
): ProjectBriefArtifact {
  return renderStructuredBrief(buildDeterministicStructuredBrief(input), {
    mode: "deterministic",
    fallback: false,
  })
}

/**
 * Deterministically renders a clean, client-facing Hebrew requirements
 * specification from canonical project state without exposing internal IDs.
 */
export function buildCanonicalProjectBrief(input: CanonicalBriefInput): string {
  return buildCanonicalProjectBriefArtifact(input).markdown
}
