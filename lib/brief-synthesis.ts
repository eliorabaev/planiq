import { createGoogle } from "@ai-sdk/google"
import { generateText, Output, type LanguageModel } from "ai"
import { z } from "zod"

import { logEvent } from "@/lib/logger"
import { GEMINI_MODEL } from "@/lib/models"
import {
  buildCanonicalProjectBriefArtifact,
  buildCompletenessNote,
  deterministicEntryForFact,
  projectBriefFacts,
  renderStructuredBrief,
  type BriefEntry,
  type BriefEntryStatus,
  type BriefSection,
  type CanonicalBriefInput,
  type CanonicalBriefProjection,
  type CanonicalFact,
  type ProjectBriefArtifact,
} from "@/lib/project-brief"

const BRIEF_MAX_OUTPUT_TOKENS = 4096
const BRIEF_TIMEOUT_MS = 20_000

// Keep the wire schema free of string/array length bounds so Gemini's structured-output
// grammar stays compact; enforce all size/trim constraints locally with aiBriefDraftSchema.
const geminiBriefWireSchema = z.object({
  title: z.string(),
  completenessNote: z.string().optional(),
  backgroundParagraphs: z.array(
    z.object({ text: z.string(), sourceKeys: z.array(z.string()) })
  ),
  sections: z.array(
    z.object({
      kind: z.enum([
        "objectives",
        "scope",
        "exclusions",
        "stakeholders",
        "requirements",
        "integrations",
        "constraints",
        "acceptance",
        "domain",
      ]),
      title: z.string(),
      layout: z.enum(["list", "table"]),
      items: z.array(
        z.object({
          label: z.string().optional(),
          text: z.string(),
          sourceKeys: z.array(z.string()),
        })
      ),
    })
  ),
  acceptanceStatus: z.enum(["defined", "not_defined"]),
  acceptanceEmptyNotice: z.string().optional(),
  unconfirmedProposals: z.array(
    z.object({ text: z.string(), sourceKeys: z.array(z.string()) })
  ),
  unresolvedDecisions: z.array(
    z.object({
      topicTitle: z.string().optional(),
      text: z.string(),
      sourceKeys: z.array(z.string()),
    })
  ),
  notApplicableDecisions: z.array(
    z.object({
      topicTitle: z.string().optional(),
      text: z.string(),
      sourceKeys: z.array(z.string()),
    })
  ),
})

const sourceKeysSchema = z.array(z.string().trim().min(1).max(16)).min(1).max(8)

const aiBriefSectionSchema = z.object({
  kind: z.enum([
    "objectives",
    "scope",
    "exclusions",
    "stakeholders",
    "requirements",
    "integrations",
    "constraints",
    "acceptance",
    "domain",
  ]),
  title: z.string().trim().min(1).max(100),
  layout: z.enum(["list", "table"]),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80).optional(),
        text: z.string().trim().min(1).max(500),
        sourceKeys: sourceKeysSchema,
      })
    )
    .max(20),
})

/** Structured output schema for the single bounded draft-only brief synthesis call. */
export const aiBriefDraftSchema = z.object({
  title: z.string().trim().min(1).max(120),
  completenessNote: z.string().trim().min(1).max(400).optional(),
  backgroundParagraphs: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(500),
        sourceKeys: sourceKeysSchema,
      })
    )
    .max(3),
  sections: z.array(aiBriefSectionSchema).max(10),
  acceptanceStatus: z.enum(["defined", "not_defined"]),
  acceptanceEmptyNotice: z.string().trim().min(1).max(300).optional(),
  unconfirmedProposals: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(500),
        sourceKeys: sourceKeysSchema,
      })
    )
    .max(20),
  unresolvedDecisions: z
    .array(
      z.object({
        topicTitle: z.string().trim().min(1).max(100).optional(),
        text: z.string().trim().min(1).max(400),
        sourceKeys: sourceKeysSchema,
      })
    )
    .max(24),
  notApplicableDecisions: z
    .array(
      z.object({
        topicTitle: z.string().trim().min(1).max(100).optional(),
        text: z.string().trim().min(1).max(400),
        sourceKeys: sourceKeysSchema,
      })
    )
    .max(16),
})

/** Parsed output type returned by the AI brief synthesizer. */
export type AiBriefDraft = z.infer<typeof aiBriefDraftSchema>

const BRIEF_SYNTHESIS_PROMPT = `אתם כותבי מסמכי אפיון ודרישות בכירים של PlanIQ.
המירו את נתוני הפרויקט הקנוניים למסמך אפיון מקצועי, תמציתי וקריא בעברית המיועד ללקוח, למנהל פרויקט או לצוות ביצוע.

עקרונות מחייבים:
1. כותרת המסמך (title): כתבו כותרת מקצועית, קצרה וספציפית לפרויקט (למשל: "אפיון אפליקציה לקביעת תורים למספרה" או "אפיון כנס שנתי קהילתי לחדשנות בחינוך"). אל תכתבו כותרת כללית כגון "מסמך הגדרת הפרויקט".
2. נסחו שאלות ותשובות גולמיות לעברית מקצועית בגוף שלישי. אל תציגו נוסח גולמי של שאלון ואל תוסיפו משפטי פתיחה גנריים שמסבירים מחדש את כותרת הסעיף.
3. הימנעו מכפילויות: כל סעיף (רקע, היקף, דרישות, הצעות) צריך להוסיף מידע מובחן ולא לחזור על אותו ניסוח שוב ושוב.
4. התאימו את שמות הסעיפים לתחום הפרויקט בפועל (תוכנה, שיפוץ, תהליך ארגוני, אירוע או כל תחום אחר).
5. הבחינו בבירור בין:
   - רקע ומטרת הפרויקט (backgroundParagraphs) — פסקה אחת קצרה וממוקדת.
   - יעדים עסקיים ומדדי הצלחה (kind: "objectives").
   - היקף, דרישות ואינטגרציות (scope / requirements / integrations / domain).
   - אילוצים ומגבלות (kind: "constraints", העדיפו layout: "table" כשיש שני אילוצים ומעלה).
   - קריטריוני קבלה (kind: "acceptance") — תנאי בדיקה ומסירה בלבד. אם נמסר רק מדד הצלחה עסקי, הציבו אותו ב-"objectives" וקבעו acceptanceStatus: "not_defined" עם acceptanceEmptyNotice קצר.
6. שמרו על סמכות הנתונים ללא פשרות:
   - השתמשו ב-description, confirmedItems ו-answeredQuestions בלבד ב-backgroundParagraphs וב-sections.
   - פריטים מ-proposedItems אינם מאושרים — הציגו אותם אך ורק ב-unconfirmedProposals בניסוח תמציתי המבהיר מה ממתין לאישור.
   - basis="stated" פירושו שהערך תואם ציטוט ישיר, אך עדיין נדרש אישור; basis="interpretation" הוא פרשנות בלבד. שמרו על ההבחנה בתוך unconfirmedProposals.
   - אם אין פריטים מאושרים או תיאור מקור, השאירו backgroundParagraphs ריק. אל תשתמשו בהצעות או בשאלות פתוחות כדי למלא רקע או סעיפים.
   - נסחו כל פריט מ-unresolvedIssues ב-unresolvedDecisions וכל פריט מ-notApplicableIssues ב-notApplicableDecisions כתיאור נושא מקצועי ותמציתי בעברית (ולא כנוסח השאלה הגולמית).
7. מניעת סתירות בשלמות האפיון (completenessNote):
   - נושא שמופיע ב-notApplicableIssues הוחרג במפורש — לעולם אל תציגו אותו כנושא חסר, פתוח או דרוש להשלמה ב-completenessNote או ב-unresolvedDecisions.
   - ציינו ב-completenessNote רק פערים אמיתיים (כגון היעדר קריטריוני קבלה, הצעות שטרם אושרו, או נושאים מתוך unresolvedIssues).
8. אל תמציאו דרישות, כללי עבודה, זמני ביטול, אמצעי תשלום, תזכורות, תפקידים, מספרים, תאריכים או מערכות שלא נמסרו במפורש במקורות.
9. אל תכתבו מזהים פנימיים או מפתחות מקור (D0, I1, Q1, P1, discovery:, legacy:, ev0, answer:) בתוך טקסט המסמך. ציינו מפתחות מקור רק בשדה sourceKeys.`

const leakedMetadataPattern =
  /(?:\b(?:D0|[IQP]\d+)\b|discovery:|legacy:|discovery-local:|answer:\d+|\bev\d+\b)/u

const unresolvedAuthorities = new Set<BriefEntryStatus>([
  "conflict",
  "open",
  "unknown",
  "deferred",
])

function extractNumbers(text: string) {
  return new Set(
    (text.match(/\d+(?:[.,]\d+)*/gu) ?? []).map((n) => n.replace(/,/gu, ""))
  )
}

function hasUngroundedNumbers(text: string, facts: readonly CanonicalFact[]) {
  const corpus = facts
    .flatMap(({ label, question, text: value, quotes }) => [
      label ?? "",
      question ?? "",
      value,
      ...quotes,
    ])
    .join(" ")
  const allowed = extractNumbers(corpus)
  if (/(?:ראשונה|ראשון|אחת|אחד)/u.test(corpus)) allowed.add("1")
  for (const num of extractNumbers(text)) {
    if (!allowed.has(num)) return true
  }
  return false
}

function buildPromptPayload(
  profile: CanonicalBriefInput["profile"],
  projection: CanonicalBriefProjection
) {
  const description = projection.byKey.get("D0")
  return {
    profile,
    description: description
      ? { sourceKey: description.key, text: description.text }
      : null,
    confirmedItems: projection.facts
      .filter(
        ({ authority, sourceRef }) =>
          authority === "confirmed" && sourceRef.kind === "item"
      )
      .map(({ key, label, text, quotes }) => ({
        sourceKey: key,
        label: label ?? "",
        value: text,
        quotes,
      })),
    answeredQuestions: projection.facts
      .filter(
        ({ authority, sourceRef }) =>
          authority === "confirmed" && sourceRef.kind === "issue"
      )
      .map(({ key, topic, question, text, quotes }) => ({
        sourceKey: key,
        topic: topic ?? "",
        question: question ?? "",
        answer: text,
        quotes,
      })),
    proposedItems: projection.facts
      .filter(({ authority }) => authority === "proposed")
      .map(({ key, label, text, basis, grounded, quotes }) => ({
        sourceKey: key,
        label: label ?? "",
        value: text,
        basis: basis ?? "interpretation",
        grounded,
        quotes,
      })),
    unresolvedIssues: projection.facts
      .filter(({ authority }) => unresolvedAuthorities.has(authority))
      .map(({ key, authority, topic, text }) => ({
        sourceKey: key,
        status: authority,
        topic: topic ?? "",
        description: text,
      })),
    notApplicableIssues: projection.facts
      .filter(({ authority }) => authority === "not_applicable")
      .map(({ key, topic, text }) => ({
        sourceKey: key,
        topic: topic ?? "",
        description: text,
      })),
  }
}

function resolveFacts(
  keys: readonly string[],
  byKey: ReadonlyMap<string, CanonicalFact>
) {
  const resolved: CanonicalFact[] = []
  for (const key of new Set(keys)) {
    const fact = byKey.get(key)
    if (!fact) return undefined
    resolved.push(fact)
  }
  return resolved.length ? resolved : undefined
}

function makeEntry(
  facts: readonly CanonicalFact[],
  fields: Pick<BriefEntry, "label" | "text" | "grounded" | "status">
): BriefEntry {
  return {
    ...fields,
    sourceRefs: facts.map(({ sourceRef }) => sourceRef),
    evidenceIds: [
      ...new Set(facts.flatMap(({ evidenceIds }) => evidenceIds)),
    ].sort(),
  }
}

/**
 * Validates an AI-synthesized brief against canonical source keys, authority
 * boundaries, metadata leakage, and numeric fabrication checks, preserving any
 * omitted canonical decisions before rendering to Markdown.
 */
export function validateAndBuildSynthesizedBrief(
  draft: AiBriefDraft,
  input: CanonicalBriefInput,
  projection = projectBriefFacts(input)
):
  { ok: true; artifact: ProjectBriefArtifact } | { ok: false; reason: string } {
  const { byKey, facts } = projection
  const covered = new Set<string>()

  const checkCleanText = (
    text: string,
    cited: readonly CanonicalFact[],
    extra?: string
  ) => {
    if (leakedMetadataPattern.test(text)) return "metadata_leak_detected"
    if (extra && leakedMetadataPattern.test(extra))
      return "metadata_leak_detected"
    if (hasUngroundedNumbers(text, cited)) return "ungrounded_number"
    return undefined
  }

  const background: BriefEntry[] = []
  for (const para of draft.backgroundParagraphs) {
    const cited = resolveFacts(para.sourceKeys, byKey)
    if (!cited || cited.some(({ authority }) => authority !== "confirmed")) {
      return { ok: false, reason: "authority_violation" }
    }
    const err = checkCleanText(para.text, cited)
    if (err) return { ok: false, reason: err }
    for (const fact of cited) covered.add(fact.key)
    background.push(makeEntry(cited, { text: para.text }))
  }

  const sections: BriefSection[] = []
  for (const section of draft.sections) {
    if (leakedMetadataPattern.test(section.title)) {
      return { ok: false, reason: "metadata_leak_detected" }
    }
    const entries: BriefEntry[] = []
    for (const item of section.items) {
      const cited = resolveFacts(item.sourceKeys, byKey)
      if (!cited || cited.some(({ authority }) => authority !== "confirmed")) {
        return { ok: false, reason: "authority_violation" }
      }
      const err = checkCleanText(item.text, cited, item.label)
      if (err) return { ok: false, reason: err }
      for (const fact of cited) covered.add(fact.key)
      entries.push(makeEntry(cited, { label: item.label, text: item.text }))
    }
    if (entries.length) {
      sections.push({
        kind: section.kind,
        title: section.title,
        layout: section.layout,
        entries,
      })
    }
  }

  const confirmedFacts = facts.filter(
    ({ authority }) => authority === "confirmed"
  )
  const missingConfirmed = confirmedFacts.filter(
    ({ key }) => key !== "D0" && !covered.has(key)
  )
  if (
    missingConfirmed.length > 0 ||
    (background.length === 0 && Boolean(input.description?.trim()))
  ) {
    return { ok: false, reason: "incomplete_confirmed_coverage" }
  }

  const proposals: BriefEntry[] = []
  for (const prop of draft.unconfirmedProposals) {
    const cited = resolveFacts(prop.sourceKeys, byKey)
    if (
      !cited ||
      !cited.some(({ authority }) => authority === "proposed") ||
      cited.some(
        ({ authority }) => authority !== "proposed" && authority !== "confirmed"
      )
    ) {
      return { ok: false, reason: "authority_violation" }
    }
    const err = checkCleanText(prop.text, cited)
    if (err) return { ok: false, reason: err }
    const proposedCited = cited.filter(
      ({ authority }) => authority === "proposed"
    )
    for (const fact of proposedCited) covered.add(fact.key)
    proposals.push(
      makeEntry(cited, {
        text: prop.text,
        grounded: proposedCited.every(({ grounded }) => grounded),
      })
    )
  }

  const unresolvedDecisions: BriefEntry[] = []
  for (const dec of draft.unresolvedDecisions) {
    const cited = resolveFacts(dec.sourceKeys, byKey)
    if (
      !cited ||
      cited.some(({ authority }) => !unresolvedAuthorities.has(authority))
    ) {
      return { ok: false, reason: "authority_violation" }
    }
    const err = checkCleanText(dec.text, cited, dec.topicTitle)
    if (err) return { ok: false, reason: err }
    for (const fact of cited) covered.add(fact.key)
    unresolvedDecisions.push(
      makeEntry(cited, {
        label: dec.topicTitle,
        text: dec.text,
        status: cited[0].authority as BriefEntry["status"],
      })
    )
  }

  const notApplicableDecisions: BriefEntry[] = []
  for (const dec of draft.notApplicableDecisions) {
    const cited = resolveFacts(dec.sourceKeys, byKey)
    if (
      !cited ||
      cited.some(({ authority }) => authority !== "not_applicable")
    ) {
      return { ok: false, reason: "authority_violation" }
    }
    const err = checkCleanText(dec.text, cited, dec.topicTitle)
    if (err) return { ok: false, reason: err }
    for (const fact of cited) covered.add(fact.key)
    notApplicableDecisions.push(
      makeEntry(cited, {
        label: dec.topicTitle,
        text: dec.text,
        status: "not_applicable",
      })
    )
  }

  // Deterministically preserve any canonical proposals or decisions omitted by the model.
  for (const fact of facts) {
    if (covered.has(fact.key)) continue
    if (fact.authority === "proposed") {
      proposals.push(deterministicEntryForFact(fact, input.profile))
    } else if (fact.authority === "not_applicable") {
      notApplicableDecisions.push(
        deterministicEntryForFact(fact, input.profile)
      )
    } else if (unresolvedAuthorities.has(fact.authority)) {
      unresolvedDecisions.push(deterministicEntryForFact(fact, input.profile))
    }
  }

  const hasAcceptanceCriteria = sections.some(
    ({ kind, entries }) => kind === "acceptance" && entries.length > 0
  )
  const hasBusinessObjective = sections.some(
    ({ kind, entries }) => kind === "objectives" && entries.length > 0
  )
  if (!hasAcceptanceCriteria) {
    const notice =
      draft.acceptanceEmptyNotice &&
      !leakedMetadataPattern.test(draft.acceptanceEmptyNotice) &&
      !hasUngroundedNumbers(draft.acceptanceEmptyNotice, facts)
        ? draft.acceptanceEmptyNotice
        : hasBusinessObjective
          ? "טרם הוגדרו קריטריוני קבלה פונקציונליים מפורטים. מדד ההצלחה שצוין מופיע בסעיף היעדים ומדדי ההצלחה."
          : "טרם הוגדרו קריטריוני קבלה מפורטים לפרויקט."
    sections.push({
      kind: "acceptance",
      title: "קריטריוני קבלה",
      layout: "list",
      emptyNotice: notice,
      entries: [],
    })
  }

  const title =
    draft.title &&
    !leakedMetadataPattern.test(draft.title) &&
    !hasUngroundedNumbers(draft.title, confirmedFacts)
      ? draft.title
      : undefined

  const fallbackCompleteness = buildCompletenessNote({
    hasAcceptanceCriteria,
    hasBusinessObjective,
    unresolvedCount: unresolvedDecisions.length,
    proposalCount: proposals.length,
    confirmedCount: confirmedFacts.length,
  })
  // Never let a completeness note contradict an explicitly excluded (not_applicable) decision.
  const mentionsExcludedTopic =
    Boolean(draft.completenessNote) &&
    notApplicableDecisions.some(({ label, text }) => {
      const phrase = (label ?? text).trim()
      return phrase.length >= 6 && draft.completenessNote!.includes(phrase)
    })
  const completenessNote =
    draft.completenessNote &&
    !mentionsExcludedTopic &&
    !leakedMetadataPattern.test(draft.completenessNote) &&
    !hasUngroundedNumbers(draft.completenessNote, facts)
      ? draft.completenessNote
      : fallbackCompleteness

  const artifact = renderStructuredBrief(
    {
      title,
      completenessNote,
      background,
      sections,
      proposals,
      unresolvedDecisions,
      notApplicableDecisions,
    },
    { mode: "ai", fallback: false }
  )

  if (leakedMetadataPattern.test(artifact.markdown)) {
    return { ok: false, reason: "metadata_leak_detected" }
  }
  return { ok: true, artifact }
}

/**
 * Runs a single bounded, evidence-grounded Gemini synthesis call to generate a
 * professional Hebrew specification, falling back cleanly to the deterministic
 * renderer if the provider is unavailable or validation fails.
 */
export async function synthesizeProjectBrief({
  input,
  apiKey,
  model,
  signal,
}: {
  input: CanonicalBriefInput
  apiKey?: string
  model?: LanguageModel
  signal?: AbortSignal
}): Promise<ProjectBriefArtifact> {
  const projection = projectBriefFacts(input)
  if (projection.facts.length === 0) {
    return buildCanonicalProjectBriefArtifact(input)
  }

  const startedAt = Date.now()
  const fallbackWith = (
    reason: string,
    error?: string
  ): ProjectBriefArtifact => {
    logEvent("warn", "brief.synthesis.fallback", {
      profile: input.profile,
      reason,
      durationMs: Date.now() - startedAt,
      ...(error ? { error } : {}),
    })
    return {
      ...buildCanonicalProjectBriefArtifact(input),
      mode: "deterministic",
      fallback: true,
      fallbackReason: reason,
    }
  }

  const trimmedKey = apiKey?.trim()
  const resolvedModel =
    model ??
    (trimmedKey
      ? createGoogle({ apiKey: trimmedKey })(GEMINI_MODEL.id)
      : undefined)
  if (!resolvedModel) return fallbackWith("missing_api_key")

  const abortSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(BRIEF_TIMEOUT_MS)])
    : AbortSignal.timeout(BRIEF_TIMEOUT_MS)

  try {
    const { output } = await generateText({
      model: resolvedModel,
      system: BRIEF_SYNTHESIS_PROMPT,
      prompt: `נתוני הפרויקט הקנוניים לניסוח מסמך האפיון:\n${JSON.stringify(
        buildPromptPayload(input.profile, projection)
      )}`,
      output: Output.object({ schema: geminiBriefWireSchema }),
      maxOutputTokens: BRIEF_MAX_OUTPUT_TOKENS,
      maxRetries: 0,
      abortSignal,
    })

    const parsed = aiBriefDraftSchema.safeParse(output)
    if (!parsed.success) return fallbackWith("invalid_draft_shape")
    const validated = validateAndBuildSynthesizedBrief(
      parsed.data,
      input,
      projection
    )
    if (!validated.ok) return fallbackWith(validated.reason)
    logEvent("info", "brief.synthesis.succeeded", {
      profile: input.profile,
      durationMs: Date.now() - startedAt,
      traceCount: validated.artifact.traceability.length,
    })
    return validated.artifact
  } catch (err) {
    return fallbackWith(
      "provider_error",
      err instanceof Error ? err.message.slice(0, 200) : undefined
    )
  }
}
