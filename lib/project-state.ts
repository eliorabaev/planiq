import { z } from "zod"

import type { ChatUIMessage } from "@/tools"

const stableId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/)
const index = z.number().int().nonnegative()
const span = {
  id: stableId,
  start: index,
  end: index,
  quote: z.string().min(1).max(4000),
}

// Offsets are half-open UTF-16 indices into the exact addressed unit of text.
export const projectEvidenceSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("user-text"),
    messageId: stableId,
    partIndex: index,
    ...span,
  }),
  z.strictObject({
    type: z.literal("questionnaire-answer"),
    messageId: stableId,
    toolCallId: stableId,
    answerIndex: index,
    ...span,
  }),
  z.strictObject({
    type: z.literal("document-block"),
    documentId: stableId,
    blockId: stableId,
    ...span,
  }),
])

type EvidenceInput = z.infer<typeof projectEvidenceSchema>
type DocumentEvidence = Extract<EvidenceInput, { type: "document-block" }>

export type ProjectEvidenceSource = {
  [Type in EvidenceInput["type"]]: Omit<
    Extract<EvidenceInput, { type: Type }>,
    keyof typeof span
  > & { text: string } & (Type extends "document-block"
      ? { locator: string }
      : object)
}[EvidenceInput["type"]]

export type ProjectEvidence =
  | Exclude<EvidenceInput, DocumentEvidence>
  | (DocumentEvidence & { locator: string })

// Build this catalog from trusted source records for the project.
export type ProjectEvidenceContext = {
  projectId: string
  sources: readonly ProjectEvidenceSource[]
}

function sourceAddress(source: EvidenceInput | ProjectEvidenceSource) {
  switch (source.type) {
    case "user-text":
      return [source.type, source.messageId, source.partIndex]
    case "questionnaire-answer":
      return [
        source.type,
        source.messageId,
        source.toolCallId,
        source.answerIndex,
      ]
    case "document-block":
      return [source.type, source.documentId, source.blockId]
  }
}

function verifyEvidence(
  evidence: EvidenceInput,
  sources: readonly ProjectEvidenceSource[]
): ProjectEvidence | undefined {
  const address = JSON.stringify(sourceAddress(evidence))
  const matches = sources.filter(
    (source) => JSON.stringify(sourceAddress(source)) === address
  )
  const [source] = matches
  if (
    matches.length !== 1 ||
    evidence.start >= evidence.end ||
    evidence.end > source.text.length ||
    source.text.slice(evidence.start, evidence.end) !== evidence.quote
  ) {
    return undefined
  }
  if (evidence.type === "document-block") {
    if (source.type !== "document-block" || !source.locator.trim())
      return undefined
    return { ...evidence, locator: source.locator }
  }
  return evidence
}

const textValue = z.string().trim().min(1).max(600)
const evidenceIds = z.array(stableId).max(32)
const links = {
  evidenceIds,
  dependsOnItemIds: z.array(stableId).max(32),
}
const itemDraft = z.strictObject({
  id: stableId,
  label: z.string().trim().min(1).max(80),
  value: textValue,
  basis: z.enum(["stated", "interpretation"]).optional(),
  ...links,
})
const issueDraft = z.strictObject({
  id: stableId,
  topic: stableId,
  kind: z.enum(["gap", "conflict"]),
  description: textValue,
  question: z.string().trim().min(1).max(220).optional(),
  ...links,
})

export const projectItemSchema = itemDraft.extend({
  status: z.enum(["proposed", "confirmed", "invalidated"]),
  decisionOperationId: stableId.optional(),
})
export const projectIssueSchema = issueDraft.extend({
  status: z.enum([
    "open",
    "answered",
    "unknown",
    "deferred",
    "not_applicable",
    "invalidated",
  ]),
  decisionOperationId: stableId.optional(),
  answer: z.object({ value: textValue, evidenceIds }).optional(),
})

const operationEnvelope = {
  version: z.literal(1),
  projectId: stableId,
  id: stableId,
  baseRevision: index,
}

export const assistantProjectOperationSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      ...operationEnvelope,
      type: z.literal("propose"),
      evidence: z.array(projectEvidenceSchema).max(32),
      items: z.array(itemDraft).max(32),
      issues: z.array(issueDraft).max(32),
    })
    .refine(({ items, issues }) => items.length + issues.length > 0),
  z
    .strictObject({
      ...operationEnvelope,
      type: z.literal("discovery"),
      evidence: z.array(projectEvidenceSchema).max(32),
      items: z.array(itemDraft).max(32),
      replacements: z
        .array(z.strictObject({ itemId: stableId, item: itemDraft }))
        .max(16),
      issues: z.array(issueDraft).max(32),
      resolvedIssues: z
        .array(z.strictObject({ issueId: stableId, evidenceIds }))
        .max(16)
        .optional(),
    })
    .refine(
      ({ items, replacements, issues, resolvedIssues }) =>
        items.length +
          replacements.length +
          issues.length +
          (resolvedIssues?.length ?? 0) >
        0
    ),
])

export const humanProjectOperationSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...operationEnvelope,
    type: z.literal("confirm"),
    itemId: stableId,
  }),
  z.strictObject({
    ...operationEnvelope,
    type: z.literal("correct"),
    itemId: stableId,
    value: textValue,
    evidence: z.array(projectEvidenceSchema).max(32),
    evidenceIds,
  }),
  z.strictObject({
    ...operationEnvelope,
    type: z.literal("answer-issue"),
    issueId: stableId,
    value: textValue.optional(),
    evidence: z.array(projectEvidenceSchema).max(32),
    evidenceIds,
  }),
  z.strictObject({
    ...operationEnvelope,
    type: z.literal("set-issue-status"),
    issueId: stableId,
    status: z.enum(["unknown", "deferred", "not_applicable", "open"]),
    evidence: z.array(projectEvidenceSchema).max(1).optional(),
  }),
])

type AssistantProjectOperation = z.infer<typeof assistantProjectOperationSchema>
type HumanProjectOperation = z.infer<typeof humanProjectOperationSchema>
type ProjectItem = z.infer<typeof projectItemSchema>
export type ProjectIssueDraft = z.infer<typeof issueDraft>
export type ProjectIssue = z.infer<typeof projectIssueSchema>

// Legacy replay linked evidence to open fields only for explicit unknowns.
function isLegacyUnknownIssue(issue: ProjectIssue) {
  return (
    issue.id.startsWith("legacy:") &&
    issue.status === "open" &&
    issue.evidenceIds.length > 0 &&
    !issue.decisionOperationId
  )
}

export type ProjectJournalEntry =
  | { authority: "assistant"; operation: AssistantProjectOperation }
  | { authority: "human"; operation: HumanProjectOperation }

export type CanonicalProjectState = {
  version: 1
  projectId: string
  revision: number
  evidence: readonly ProjectEvidence[]
  items: readonly ProjectItem[]
  issues: readonly ProjectIssue[]
  journal: readonly ProjectJournalEntry[]
}

export function createProjectState(projectId: string): CanonicalProjectState {
  return {
    version: 1,
    projectId: stableId.parse(projectId),
    revision: 0,
    evidence: [],
    items: [],
    issues: [],
    journal: [],
  }
}

type ProjectOperationError =
  | "invalid-operation"
  | "wrong-project"
  | "duplicate-id"
  | "stale-revision"
  | "invalid-evidence"
  | "missing-reference"
  | "invalid-transition"

export type ProjectOperationResult =
  | { ok: true; state: CanonicalProjectState }
  | { ok: false; state: CanonicalProjectState; error: ProjectOperationError }

function hasDuplicates(ids: readonly string[]) {
  return new Set(ids).size !== ids.length
}

function applyCanonicalOperation(
  state: CanonicalProjectState,
  entry: ProjectJournalEntry,
  context: ProjectEvidenceContext
): ProjectOperationResult {
  const reject = (error: ProjectOperationError): ProjectOperationResult => ({
    ok: false,
    state,
    error,
  })
  const { operation } = entry
  if (
    operation.projectId !== state.projectId ||
    context.projectId !== state.projectId
  ) {
    return reject("wrong-project")
  }
  const previous = state.journal.find(
    ({ operation: prior }) => prior.id === operation.id
  )
  if (previous) {
    return JSON.stringify(previous) === JSON.stringify(entry)
      ? { ok: true, state }
      : reject("duplicate-id")
  }
  if (operation.baseRevision !== state.revision) return reject("stale-revision")

  const evidence = [...state.evidence]
  const knownEvidence = new Set(evidence.map(({ id }) => id))
  for (const input of "evidence" in operation
    ? (operation.evidence ?? [])
    : []) {
    if (knownEvidence.has(input.id)) return reject("duplicate-id")
    const verified = verifyEvidence(input, context.sources)
    if (!verified) return reject("invalid-evidence")
    evidence.push(verified)
    knownEvidence.add(input.id)
  }

  let items = state.items
  let issues = state.issues
  if (operation.type === "propose" || operation.type === "discovery") {
    const replacements =
      operation.type === "discovery" ? operation.replacements : []
    const resolvedIssues =
      operation.type === "discovery" ? (operation.resolvedIssues ?? []) : []
    const addedItems = [
      ...operation.items,
      ...replacements.map(({ item }) => item),
    ]
    const itemIds = new Set([...items, ...addedItems].map(({ id }) => id))
    const ids = [
      ...items.map(({ id }) => id),
      ...issues.map(({ id }) => id),
      ...addedItems.map(({ id }) => id),
      ...operation.issues.map(({ id }) => id),
    ]
    if (hasDuplicates(ids)) return reject("duplicate-id")
    if (hasDuplicates(resolvedIssues.map(({ issueId }) => issueId))) {
      return reject("duplicate-id")
    }
    for (const resolved of resolvedIssues) {
      const target = issues.find(({ id }) => id === resolved.issueId)
      if (!target) return reject("missing-reference")
      if (target.status !== "open") return reject("invalid-transition")
      if (resolved.evidenceIds.length === 0) return reject("invalid-evidence")
      if (hasDuplicates(resolved.evidenceIds)) return reject("duplicate-id")
      if (resolved.evidenceIds.some((id) => !knownEvidence.has(id))) {
        return reject("missing-reference")
      }
    }
    if (
      hasDuplicates(replacements.map(({ itemId }) => itemId)) ||
      replacements.some(({ itemId, item }) => {
        const current = items.find(({ id }) => id === itemId)
        return (
          !current ||
          current.status !== "proposed" ||
          current.decisionOperationId !== undefined ||
          item.id === itemId
        )
      })
    ) {
      return reject("invalid-transition")
    }
    const activeItems = new Set(
      items
        .filter(
          ({ id, status }) =>
            status !== "invalidated" &&
            !replacements.some((replacement) => replacement.itemId === id)
        )
        .map(({ id }) => id)
    )
    for (const { id, dependsOnItemIds, evidenceIds } of [
      ...addedItems,
      ...operation.issues,
    ]) {
      if (hasDuplicates(dependsOnItemIds) || hasDuplicates(evidenceIds)) {
        return reject("duplicate-id")
      }
      if (
        dependsOnItemIds.some((id) => !itemIds.has(id)) ||
        evidenceIds.some((id) => !knownEvidence.has(id))
      ) {
        return reject("missing-reference")
      }
      if (dependsOnItemIds.some((id) => !activeItems.has(id))) {
        return reject("invalid-transition")
      }
      if (addedItems.some((item) => item.id === id)) activeItems.add(id)
    }
    if (operation.type === "discovery" && replacements.length) {
      const invalidated = new Set<string>()
      items = items.map((item): ProjectItem => {
        if (replacements.some(({ itemId }) => itemId === item.id)) {
          invalidated.add(item.id)
          return { ...item, status: "invalidated" }
        }
        if (item.dependsOnItemIds.some((id) => invalidated.has(id))) {
          if (item.status === "confirmed" || item.decisionOperationId) {
            return item
          }
          invalidated.add(item.id)
          return { ...item, status: "invalidated" }
        }
        return item
      })
      issues = issues.map((issue) =>
        issue.dependsOnItemIds.some((id) => invalidated.has(id))
          ? { ...issue, status: "invalidated" }
          : issue
      )
    }
    if (resolvedIssues.length) {
      const resolvedById = new Map(
        resolvedIssues.map(({ issueId, evidenceIds }) => [issueId, evidenceIds])
      )
      issues = issues.map((issue) => {
        const extraEvidence = resolvedById.get(issue.id)
        if (!extraEvidence) return issue
        return {
          ...issue,
          status: "answered",
          evidenceIds: [
            ...new Set([...issue.evidenceIds, ...extraEvidence]),
          ].slice(0, 32),
        }
      })
    }
    items = [
      ...items,
      ...addedItems.map((item): ProjectItem => ({
        ...item,
        status: "proposed",
      })),
    ]
    issues = [
      ...issues,
      ...operation.issues.map((issue): ProjectIssue => {
        const claims =
          issue.kind === "conflict"
            ? issue.dependsOnItemIds.map(
                (id) => items.find((item) => item.id === id)?.evidenceIds ?? []
              )
            : []
        const [left, right] = claims
        let pair: string[] = []
        if (left?.length && right?.length) {
          const addresses = new Map(
            evidence.map((entry) => [
              entry.id,
              JSON.stringify(sourceAddress(entry)),
            ])
          )
          pair = left.flatMap((id) =>
            right
              .filter((other) => addresses.get(id) !== addresses.get(other))
              .map((other) => [id, other])
          )[0] ?? [left[0], right[0]]
        }
        return {
          ...issue,
          status: "open",
          evidenceIds: [
            ...new Set([...pair, ...issue.evidenceIds, ...claims.flat()]),
          ].slice(0, 32),
        }
      }),
    ]
  } else if ("issueId" in operation) {
    const issue = issues.find(({ id }) => id === operation.issueId)
    if (!issue) return reject("missing-reference")
    const status =
      operation.type === "answer-issue" ? "answered" : operation.status
    if (
      issue.status === "invalidated" ||
      (issue.status === status && !isLegacyUnknownIssue(issue)) ||
      (status !== "open" &&
        (issue.status === "answered" || issue.status === "not_applicable"))
    ) {
      return reject("invalid-transition")
    }
    let answer: ProjectIssue["answer"]
    if (operation.type === "answer-issue") {
      if (operation.value === undefined && operation.evidenceIds.length === 0) {
        return reject("invalid-evidence")
      }
      if (hasDuplicates(operation.evidenceIds)) return reject("duplicate-id")
      if (operation.evidenceIds.some((id) => !knownEvidence.has(id))) {
        return reject("missing-reference")
      }
      if (operation.value !== undefined) {
        answer = { value: operation.value, evidenceIds: operation.evidenceIds }
      }
    }
    const replyEvidence =
      operation.type === "answer-issue"
        ? operation.evidenceIds
        : operation.evidence?.map(({ id }) => id)
    issues = issues.map((current) =>
      current === issue
        ? {
            ...issue,
            status,
            decisionOperationId: operation.id,
            answer,
            evidenceIds: replyEvidence?.length
              ? [...new Set([...issue.evidenceIds, ...replyEvidence])].slice(
                  0,
                  32
                )
              : issue.evidenceIds,
          }
        : current
    )
  } else {
    const item = items.find(({ id }) => id === operation.itemId)
    if (!item) return reject("missing-reference")
    if (operation.type === "confirm") {
      if (item.status !== "proposed") return reject("invalid-transition")
      items = items.map((current) =>
        current === item
          ? { ...item, status: "confirmed", decisionOperationId: operation.id }
          : current
      )
    } else {
      if (hasDuplicates(operation.evidenceIds)) return reject("duplicate-id")
      if (operation.evidenceIds.some((id) => !knownEvidence.has(id))) {
        return reject("missing-reference")
      }
      const affected = new Set([item.id])
      // Dependencies point to earlier items, so one pass covers indirect conclusions.
      items = items.map((current): ProjectItem => {
        if (current === item) {
          return {
            ...item,
            value: operation.value,
            evidenceIds: operation.evidenceIds,
            dependsOnItemIds: [],
            status: "confirmed",
            decisionOperationId: operation.id,
          }
        }
        if (current.dependsOnItemIds.some((id) => affected.has(id))) {
          affected.add(current.id)
          return { ...current, status: "invalidated" }
        }
        return current
      })
      issues = issues.map((issue) =>
        issue.dependsOnItemIds.some((id) => affected.has(id))
          ? { ...issue, status: "invalidated" }
          : issue
      )
    }
  }

  return {
    ok: true,
    state: {
      ...state,
      revision: state.revision + 1,
      evidence,
      items,
      issues,
      journal: [...state.journal, entry],
    },
  }
}

export function applyAssistantProjectOperation(
  state: CanonicalProjectState,
  input: unknown,
  context: ProjectEvidenceContext
): ProjectOperationResult {
  const parsed = assistantProjectOperationSchema.safeParse(input)
  return parsed.success
    ? applyCanonicalOperation(
        state,
        { authority: "assistant", operation: parsed.data },
        context
      )
    : { ok: false, state, error: "invalid-operation" }
}

// Call from a trusted product interaction, never from a model or tool payload.
export function applyHumanProjectOperation(
  state: CanonicalProjectState,
  input: unknown,
  context: ProjectEvidenceContext
): ProjectOperationResult {
  const parsed = humanProjectOperationSchema.safeParse(input)
  return parsed.success
    ? applyCanonicalOperation(
        state,
        { authority: "human", operation: parsed.data },
        context
      )
    : { ok: false, state, error: "invalid-operation" }
}

const projectJournalEntrySchema = z.discriminatedUnion("authority", [
  z.strictObject({
    authority: z.literal("assistant"),
    operation: assistantProjectOperationSchema,
  }),
  z.strictObject({
    authority: z.literal("human"),
    operation: humanProjectOperationSchema,
  }),
])

// Authority comes from previously accepted journal entries supplied by the caller.
// Restore stops at the first invalid entry and returns the accepted prefix.
export function replayProjectJournal(
  context: ProjectEvidenceContext,
  journal: readonly unknown[]
): ProjectOperationResult {
  let state = createProjectState(context.projectId)
  for (const entry of journal) {
    const parsed = projectJournalEntrySchema.safeParse(entry)
    if (!parsed.success) return { ok: false, state, error: "invalid-operation" }
    const result = applyCanonicalOperation(state, parsed.data, context)
    if (!result.ok) return result
    state = result.state
  }
  return { ok: true, state }
}

const field = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(600),
  basis: z.enum(["stated", "interpretation"]).optional(),
})

export const projectUpdateSchema = z.strictObject({
  fields: z
    .array(
      z
        .strictObject(field.shape)
        .extend({ status: z.enum(["proposed", "open"]) })
    )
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

export const chatProposalSchema = z.strictObject({
  baseRevision: index,
  evidence: z
    .array(
      z.strictObject({
        id: stableId,
        sourceIndex: index,
        quote: span.quote,
        start: index.optional(),
      })
    )
    .max(32),
  items: z.array(itemDraft).max(32),
  issues: z.array(issueDraft).max(32),
})

export const chatProposalResultSchema = z.strictObject({
  operationId: stableId.nullable(),
  accepted: z.boolean(),
})

const discoveryDecisionSchema = z.strictObject({
  ref: stableId,
  topic: stableId,
  label: textValue,
  kind: z.enum(["gap", "conflict"]),
})

const discoveryQuestionSchema = z.strictObject({
  issueId: stableId.optional(),
  decisionRef: stableId.optional(),
  topic: stableId.optional(),
  topicLabel: z.string().trim().min(1).max(220).optional(),
  revisitQuote: span.quote.optional(),
  question: z.string().trim().min(1).max(220),
  choices: z.array(z.string().trim().min(1).max(160)).max(6),
})

export const discoveryTurnSchema = z.strictObject({
  facts: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(80),
        value: textValue,
        quote: span.quote,
        kind: z.enum(["stated", "interpretation"]),
      })
    )
    .max(16),
  changes: z
    .array(
      z.strictObject({
        itemId: stableId,
        label: itemDraft.shape.label.optional(),
        value: textValue,
        quote: span.quote,
        priorQuote: z.string().trim().min(3).max(160).optional(),
      })
    )
    .max(8),
  decisions: z.array(discoveryDecisionSchema).max(16).optional(),
  resolvedIssues: z
    .array(
      z.strictObject({
        issueId: stableId,
        quote: span.quote,
      })
    )
    .max(16)
    .optional(),
  ambiguities: z.array(textValue).max(8).optional(),
  unresolvedDecisions: z.array(textValue).max(8).optional(),
  nextQuestion: discoveryQuestionSchema.nullable(),
  alternativeQuestion: discoveryQuestionSchema.nullable().optional(),
})

export const transcriptExtractionSchema = z.strictObject({
  kind: z.literal("transcript_extraction"),
  requirements: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(80),
        value: textValue,
        quote: span.quote,
        kind: z.enum(["stated", "paraphrased", "interpretation"]),
      })
    )
    .max(32),
  superseded: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(80),
        oldValue: textValue,
        newValue: textValue,
        oldQuote: span.quote,
        newQuote: span.quote,
      })
    )
    .max(16),
  unresolvedDecisions: z
    .array(
      z.strictObject({
        topic: z.string().trim().min(1).max(80),
        label: textValue,
        kind: z.enum(["gap", "conflict"]),
        status: z.enum(["open", "unknown", "deferred"]),
        quote: span.quote.optional(),
      })
    )
    .max(32),
})

export type TranscriptExtraction = z.infer<typeof transcriptExtractionSchema>

export const localProjectDecisionsSchema = z.array(
  z.strictObject({
    afterOperationId: stableId,
    operation: humanProjectOperationSchema,
  })
)

export type LocalProjectDecision = z.infer<
  typeof localProjectDecisionsSchema
>[number]
type ChatProposalResult = z.infer<typeof chatProposalResultSchema>
export type DiscoveryTurnResult = ChatProposalResult & {
  focusIssueId: string | null
  question: Pick<
    z.infer<typeof discoveryQuestionSchema>,
    "question" | "choices"
  > | null
}
type ProjectUpdateResult = z.infer<typeof projectUpdateResultSchema>
type ProjectField = ProjectUpdateResult["fields"][number]
type ProjectUpdatePart = Extract<
  ChatUIMessage["parts"][number],
  { type: "tool-update_project_state" }
>

export type ProjectSession = {
  fields: Map<string, ProjectField>
  decisionItemIds: Map<string, string>
  updates: Map<
    ProjectUpdatePart,
    ProjectUpdateResult | ChatProposalResult | DiscoveryTurnResult
  >
  state: CanonicalProjectState
  sources: ProjectEvidenceSource[]
  lastToolCallId?: string
  lastToolOperationId?: string
  validDecisions: boolean
  validTranscript: boolean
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
  "עדיין לא בטוח",
  "עדיין לא בטוחה",
  "לא החלטתי",
  "עוד לא החלטתי",
  "עוד לא החלטתי עדיין",
  "עדיין לא החלטתי",
  "לא החלטתי עדיין",
  "טרם החלטתי",
  "טרם הוחלט",
  "i don't know",
  "i do not know",
  "not decided yet",
])
const notApplicableAnswers = new Set([
  "לא רלוונטי",
  "לא רלוונטית",
  "לא ישים",
  "לא ישימה",
  "n/a",
  "not applicable",
])

const pendingActionAnswers = new Set([
  ...openAnswers,
  ...notApplicableAnswers,
  "לדחות להמשך",
  "תשובה אחרת",
])

const genericDiscoveryTopics = new Set([
  "discovery_ambiguity",
  "discovery_decision",
  "discovery_question",
  "discovery_change",
])

function normalizeShortAnswer(value: string) {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[.!…؟?]+$/u, "")
    .replace(/\s+/gu, " ")
}

function operationIdForCall(toolCallId: string) {
  const id = stableId.safeParse(`tool:${toolCallId}`)
  return id.success ? id.data : null
}

export type ChatProposalRejectionReason =
  | "invalid_operation_id"
  | "invalid_schema"
  | "reserved_legacy_id"
  | "missing_evidence_source"
  | "evidence_quote_not_found"
  | "ambiguous_evidence_quote"
  | "duplicate_evidence_id"
  | "duplicate_item_id"
  | "duplicate_issue_id"
  | "duplicate_reference_id"
  | ProjectOperationError

function classifyDuplicateId(
  state: CanonicalProjectState,
  proposal: z.infer<typeof chatProposalSchema>
): ChatProposalRejectionReason {
  const existingEvidence = new Set(state.evidence.map(({ id }) => id))
  const seenEvidence = new Set<string>()
  for (const { id } of proposal.evidence) {
    if (existingEvidence.has(id) || seenEvidence.has(id)) {
      return "duplicate_evidence_id"
    }
    seenEvidence.add(id)
  }

  const existingItems = new Set(state.items.map(({ id }) => id))
  const existingIssues = new Set(state.issues.map(({ id }) => id))
  const seenItems = new Set<string>()
  for (const { id } of proposal.items) {
    if (existingItems.has(id) || existingIssues.has(id) || seenItems.has(id)) {
      return "duplicate_item_id"
    }
    seenItems.add(id)
  }

  const seenIssues = new Set<string>()
  for (const { id } of proposal.issues) {
    if (
      existingIssues.has(id) ||
      existingItems.has(id) ||
      seenItems.has(id) ||
      seenIssues.has(id)
    ) {
      return "duplicate_issue_id"
    }
    seenIssues.add(id)
  }

  for (const { dependsOnItemIds, evidenceIds } of [
    ...proposal.items,
    ...proposal.issues,
  ]) {
    if (hasDuplicates(dependsOnItemIds) || hasDuplicates(evidenceIds)) {
      return "duplicate_reference_id"
    }
  }

  return "duplicate-id"
}

export type ChatProposalDiagnostics = {
  result: ChatProposalResult
  itemCount: number
  issueCount: number
  evidenceCount: number
  reason?: ChatProposalRejectionReason
}

function applySessionOperationResult(
  session: ProjectSession,
  operation: unknown,
  apply: typeof applyAssistantProjectOperation
): ProjectOperationResult {
  const result = apply(session.state, operation, {
    projectId: session.state.projectId,
    sources: session.sources,
  })
  session.state = result.state
  return result
}

function applySessionOperation(
  session: ProjectSession,
  operation: unknown,
  apply: typeof applyAssistantProjectOperation
) {
  return applySessionOperationResult(session, operation, apply).ok
}

/**
 * Validates and applies a model state proposal while returning privacy-safe
 * rejection diagnostics and counts so callers can log and recover from failures
 * without altering the strict tool output contract.
 */
export function applyChatProposalWithDiagnostics(
  session: ProjectSession,
  input: unknown,
  toolCallId: string
): ChatProposalDiagnostics {
  const operationId = operationIdForCall(toolCallId)
  const parsed = chatProposalSchema.safeParse(input)
  const itemCount = parsed.success ? parsed.data.items.length : 0
  const issueCount = parsed.success ? parsed.data.issues.length : 0
  const evidenceCount = parsed.success ? parsed.data.evidence.length : 0
  const reject = (
    reason: ChatProposalRejectionReason
  ): ChatProposalDiagnostics => ({
    result: { operationId, accepted: false },
    itemCount,
    issueCount,
    evidenceCount,
    reason,
  })

  if (!operationId) return reject("invalid_operation_id")
  if (!parsed.success) return reject("invalid_schema")

  const { baseRevision, items, issues } = parsed.data
  if ([...items, ...issues].some(({ id }) => id.startsWith("legacy:"))) {
    return reject("reserved_legacy_id")
  }

  const evidence: EvidenceInput[] = []
  for (const { id, sourceIndex, quote, start } of parsed.data.evidence) {
    const source = session.sources[sourceIndex]
    if (!source) return reject("missing_evidence_source")
    const { text, ...address } = source
    const offset = start ?? text.indexOf(quote)
    if (offset < 0) return reject("evidence_quote_not_found")
    if (start === undefined && text.indexOf(quote, offset + 1) !== -1) {
      return reject("ambiguous_evidence_quote")
    }
    evidence.push({
      ...address,
      id,
      quote,
      start: offset,
      end: offset + quote.length,
    })
  }

  const outcome = applySessionOperationResult(
    session,
    {
      version: 1,
      type: "propose",
      projectId: session.state.projectId,
      id: operationId,
      baseRevision,
      evidence,
      items,
      issues,
    },
    applyAssistantProjectOperation
  )
  const reason = outcome.ok
    ? undefined
    : outcome.error === "duplicate-id"
      ? classifyDuplicateId(session.state, parsed.data)
      : outcome.error
  return {
    result: { operationId, accepted: outcome.ok },
    itemCount,
    issueCount,
    evidenceCount,
    ...(reason ? { reason } : {}),
  }
}

export function applyChatProposal(
  session: ProjectSession,
  input: unknown,
  toolCallId: string
): ChatProposalResult {
  return applyChatProposalWithDiagnostics(session, input, toolCallId).result
}

function discoveryChildId(operationId: string, kind: string, index: number) {
  let first = 2166136261
  let second = 0x9e3779b9
  for (let position = 0; position < operationId.length; position++) {
    const code = operationId.charCodeAt(position)
    first = Math.imul(first ^ code, 16777619)
    second = Math.imul(second ^ (code + position), 2246822519)
  }
  const hash = `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`
  return `discovery:${hash}:${kind}:${index}`
}

/**
 * Applies one structured discovery turn as a replayable assistant journal entry.
 * Model-normalized values remain proposed; only exact quote/value matches are
 * marked as directly stated, and a client decision is still required to confirm.
 */
export function applyDiscoveryTurn(
  session: ProjectSession,
  input: unknown,
  toolCallId: string
): DiscoveryTurnResult {
  const operationId = operationIdForCall(toolCallId)
  const parsed = discoveryTurnSchema.safeParse(input)
  const rejected = (): DiscoveryTurnResult => ({
    operationId,
    accepted: false,
    focusIssueId: null,
    question: null,
  })
  if (!operationId || !parsed.success) return rejected()

  const source = session.sources.at(-1)
  if (!source || source.type === "document-block") return rejected()
  const { text, ...address } = source
  const evidence: EvidenceInput[] = []
  let evidenceIndex = 0
  const evidenceForQuote = (quote: string) => {
    const existing = evidence.find((entry) => entry.quote === quote)
    if (existing) return existing.id
    const start = text.indexOf(quote)
    if (
      start < 0 ||
      text.indexOf(quote, start + 1) !== -1 ||
      quote.length > 4000
    ) {
      return undefined
    }
    const id = discoveryChildId(operationId, "ev", evidenceIndex++)
    const record: EvidenceInput = {
      ...address,
      id,
      start,
      end: start + quote.length,
      quote,
    }
    evidence.push(record)
    return record.id
  }

  const items: z.infer<typeof itemDraft>[] = []
  const replacements: { itemId: string; item: z.infer<typeof itemDraft> }[] = []
  const issues: z.infer<typeof issueDraft>[] = []
  for (const [index, fact] of parsed.data.facts.entries()) {
    if (
      pendingActionAnswers.has(normalizeShortAnswer(fact.quote)) ||
      pendingActionAnswers.has(normalizeShortAnswer(fact.value))
    )
      continue
    const evidenceId = evidenceForQuote(fact.quote)
    if (!evidenceId) return rejected()
    items.push({
      id: discoveryChildId(operationId, "fact", index),
      label: fact.label,
      value: fact.value,
      basis:
        fact.kind === "stated" && fact.value === fact.quote
          ? "stated"
          : "interpretation",
      evidenceIds: [evidenceId],
      dependsOnItemIds: [],
    })
  }

  const protectedChanges: { itemId: string; newItemId: string }[] = []
  const hasConfirmedDependents = (itemId: string) => {
    const affected = new Set([itemId])
    for (const item of session.state.items) {
      if (!item.dependsOnItemIds.some((id) => affected.has(id))) continue
      if (item.status === "confirmed" || item.decisionOperationId) return true
      affected.add(item.id)
    }
    return false
  }
  for (const [index, change] of parsed.data.changes.entries()) {
    if (
      pendingActionAnswers.has(normalizeShortAnswer(change.quote)) ||
      pendingActionAnswers.has(normalizeShortAnswer(change.value))
    )
      continue
    const current = session.state.items.find(({ id }) => id === change.itemId)
    if (!current || current.status === "invalidated") return rejected()
    if (current.value === change.value) continue
    const evidenceId = evidenceForQuote(change.quote)
    if (!evidenceId || !change.quote.includes(change.value)) return rejected()
    const oldTerm =
      change.priorQuote && current.value.includes(change.priorQuote)
        ? change.priorQuote
        : current.value
    const replacement = {
      id: discoveryChildId(operationId, "change", index),
      label:
        change.label &&
        change.label !== current.label &&
        !change.label.toLowerCase().includes(oldTerm.toLowerCase())
          ? change.label
          : change.value.slice(0, 80).trim(),
      value: change.value,
      basis:
        change.value === change.quote
          ? ("stated" as const)
          : ("interpretation" as const),
      evidenceIds: [evidenceId],
      dependsOnItemIds: [] as string[],
    }
    const explicitReplacement =
      (change.quote.includes(current.value) ||
        Boolean(
          change.priorQuote &&
          current.value.includes(change.priorQuote) &&
          change.quote.includes(change.priorQuote) &&
          !change.value.includes(change.priorQuote)
        )) &&
      /(?:במקום|במקומו|במקומה|לא\s+.{1,80}\s+אלא|instead of|replace(?:d)?)/iu.test(
        change.quote
      )
    if (
      current.status === "confirmed" ||
      current.decisionOperationId ||
      hasConfirmedDependents(current.id) ||
      !explicitReplacement
    ) {
      items.push(replacement)
      protectedChanges.push({ itemId: current.id, newItemId: replacement.id })
    } else {
      replacements.push({
        itemId: current.id,
        item: { ...replacement, basis: "stated" },
      })
    }
  }

  const resolvedIssues: { issueId: string; evidenceIds: string[] }[] = []
  const resolvedIssueIds = new Set<string>()
  for (const entry of parsed.data.resolvedIssues ?? []) {
    if (
      resolvedIssueIds.has(entry.issueId) ||
      pendingActionAnswers.has(normalizeShortAnswer(entry.quote)) ||
      pendingActionAnswers.has(normalizeShortAnswer(text))
    )
      continue
    const target = session.state.issues.find(({ id }) => id === entry.issueId)
    if (!target || target.status !== "open") continue
    const evidenceId = evidenceForQuote(entry.quote)
    if (!evidenceId) continue
    resolvedIssueIds.add(target.id)
    resolvedIssues.push({ issueId: target.id, evidenceIds: [evidenceId] })
  }

  const makeIssue = (kind: string, index: number, description: string) => ({
    id: discoveryChildId(operationId, kind, index),
    topic: kind === "ambiguity" ? "discovery_ambiguity" : "discovery_decision",
    kind: "gap" as const,
    description,
    evidenceIds: [] as string[],
    dependsOnItemIds: [] as string[],
  })

  const canRevisit = (existing: ProjectIssue, revisitQuote?: string) =>
    Boolean(
      revisitQuote &&
      text.includes(revisitQuote) &&
      !pendingActionAnswers.has(normalizeShortAnswer(revisitQuote)) &&
      !pendingActionAnswers.has(normalizeShortAnswer(text)) &&
      !session.state.evidence.some(
        ({ id, quote }) =>
          existing.evidenceIds.includes(id) && quote.includes(revisitQuote)
      )
    )

  const isLegacyTurn =
    parsed.data.decisions === undefined &&
    (parsed.data.ambiguities !== undefined ||
      parsed.data.unresolvedDecisions !== undefined)

  let focusIssueId: string | null = null
  let question: DiscoveryTurnResult["question"] = null

  if (!isLegacyTurn) {
    const decisionIdsByRef = new Map<string, string>()
    const decisionDraftsById = new Map<string, z.infer<typeof issueDraft>>()
    const seenRefs = new Set<string>()
    for (const [index, decision] of (parsed.data.decisions ?? []).entries()) {
      if (seenRefs.has(decision.ref)) continue
      seenRefs.add(decision.ref)
      const normalized = normalizeShortAnswer(decision.label)
      if (
        [...session.state.issues, ...issues].some(
          (issue) =>
            (!("status" in issue) || issue.status !== "invalidated") &&
            issue.topic === decision.topic &&
            normalizeShortAnswer(issue.description) === normalized
        )
      )
        continue
      const draft: z.infer<typeof issueDraft> = {
        id: discoveryChildId(operationId, "decision", index),
        topic: decision.topic,
        kind: decision.kind,
        description: decision.label,
        evidenceIds: [],
        dependsOnItemIds: [],
      }
      issues.push(draft)
      decisionIdsByRef.set(decision.ref, draft.id)
      decisionDraftsById.set(draft.id, draft)
    }
    for (const [index, change] of protectedChanges.entries()) {
      issues.push({
        id: discoveryChildId(operationId, "conflict", index),
        topic: "discovery_change",
        kind: "conflict",
        description: "נמסר ערך חדש לפרט שכבר אושר; נדרשת הכרעה אם לשנותו.",
        evidenceIds: [],
        dependsOnItemIds: [change.itemId, change.newItemId],
      })
    }

    for (const candidate of [
      parsed.data.nextQuestion,
      parsed.data.alternativeQuestion,
    ]) {
      if (!candidate) continue
      const decisionId = candidate.decisionRef
        ? decisionIdsByRef.get(candidate.decisionRef)
        : undefined
      if (decisionId) {
        const draft = decisionDraftsById.get(decisionId)
        if (draft) draft.question = candidate.question
        focusIssueId = decisionId
        question = { question: candidate.question, choices: candidate.choices }
        break
      }

      const referenced = candidate.issueId
        ? session.state.issues.find(({ id }) => id === candidate.issueId)
        : undefined
      const referencedOpen =
        referenced?.status === "open" && !resolvedIssueIds.has(referenced.id)
      if (referencedOpen) {
        focusIssueId = referenced.id
        question = { question: candidate.question, choices: candidate.choices }
        break
      }

      const matchingDraft = (() => {
        const normalizedQuestion = normalizeShortAnswer(candidate.question)
        const normalizedLabel = candidate.topicLabel
          ? normalizeShortAnswer(candidate.topicLabel)
          : undefined
        const byText = issues.find((issue) => {
          const normalizedDesc = normalizeShortAnswer(issue.description)
          return (
            normalizedDesc === normalizedQuestion ||
            (normalizedLabel !== undefined &&
              normalizedDesc === normalizedLabel)
          )
        })
        if (byText) return byText
        if (candidate.topic && !genericDiscoveryTopics.has(candidate.topic)) {
          const sameTopic = issues.filter(
            (issue) => issue.topic === candidate.topic
          )
          if (sameTopic.length === 1) return sameTopic[0]
        }
        return undefined
      })()
      if (matchingDraft) {
        matchingDraft.question = candidate.question
        focusIssueId = matchingDraft.id
        question = { question: candidate.question, choices: candidate.choices }
        break
      }

      const topicMatchable =
        Boolean(candidate.topic) &&
        !genericDiscoveryTopics.has(candidate.topic!)
      const repeated = session.state.issues.findLast(
        (issue) =>
          issue.status !== "invalidated" &&
          ((topicMatchable && issue.topic === candidate.topic) ||
            normalizeShortAnswer(issue.question ?? issue.description) ===
              normalizeShortAnswer(candidate.question))
      )
      const existing =
        repeated ??
        (referenced?.status !== "invalidated" ? referenced : undefined)
      const existingOpen =
        existing?.status === "open" && !resolvedIssueIds.has(existing.id)
      if (
        existing &&
        !existingOpen &&
        !canRevisit(existing, candidate.revisitQuote)
      )
        continue

      question = { question: candidate.question, choices: candidate.choices }
      if (existingOpen && existing) {
        focusIssueId = existing.id
      } else {
        const issue = makeIssue(
          "question",
          0,
          candidate.topicLabel ?? candidate.question
        )
        issues.push({
          ...issue,
          topic: existing?.topic ?? candidate.topic ?? "discovery_question",
          question: candidate.question,
        })
        focusIssueId = issue.id
      }
      break
    }
  } else {
    let selectedCandidate: z.infer<typeof discoveryQuestionSchema> | null = null
    let selectedExisting: ProjectIssue | undefined
    for (const candidate of [
      parsed.data.nextQuestion,
      parsed.data.alternativeQuestion,
    ]) {
      if (!candidate) continue
      const topicMatchable =
        Boolean(candidate.topic) &&
        !genericDiscoveryTopics.has(candidate.topic!)
      const repeated = session.state.issues.findLast(
        (issue) =>
          issue.status !== "invalidated" &&
          ((topicMatchable && issue.topic === candidate.topic) ||
            normalizeShortAnswer(issue.question ?? issue.description) ===
              normalizeShortAnswer(candidate.question))
      )
      const referenced = session.state.issues.find(
        ({ id }) => id === candidate.issueId
      )
      const existing =
        referenced?.status === "open" && !resolvedIssueIds.has(referenced.id)
          ? referenced
          : (repeated ??
            (referenced?.status !== "invalidated" ? referenced : undefined))
      const existingOpen =
        existing?.status === "open" && !resolvedIssueIds.has(existing.id)
      if (
        existing &&
        !existingOpen &&
        !canRevisit(existing, candidate.revisitQuote)
      )
        continue

      selectedCandidate = candidate
      selectedExisting = existing
      question = { question: candidate.question, choices: candidate.choices }
      break
    }

    const suppressedDescriptions = new Set(
      [
        selectedCandidate?.question,
        selectedCandidate?.topicLabel,
        selectedExisting?.description,
      ]
        .filter((entry): entry is string => Boolean(entry))
        .map(normalizeShortAnswer)
    )
    const addDecision = (kind: string, index: number, description: string) => {
      const normalized = normalizeShortAnswer(description)
      if (
        suppressedDescriptions.has(normalized) ||
        [...session.state.issues, ...issues].some(
          (issue) =>
            (!("status" in issue) || issue.status !== "invalidated") &&
            normalizeShortAnswer(issue.description) === normalized
        )
      )
        return
      issues.push(makeIssue(kind, index, description))
    }
    ;(parsed.data.ambiguities ?? []).forEach((text, index) =>
      addDecision("ambiguity", index, text)
    )
    ;(parsed.data.unresolvedDecisions ?? []).forEach((text, index) =>
      addDecision("decision", index, text)
    )
    for (const [index, change] of protectedChanges.entries()) {
      issues.push({
        id: discoveryChildId(operationId, "conflict", index),
        topic: "discovery_change",
        kind: "conflict",
        description: "נמסר ערך חדש לפרט שכבר אושר; נדרשת הכרעה אם לשנותו.",
        evidenceIds: [],
        dependsOnItemIds: [change.itemId, change.newItemId],
      })
    }

    if (selectedCandidate) {
      if (
        selectedExisting?.status === "open" &&
        !resolvedIssueIds.has(selectedExisting.id)
      ) {
        focusIssueId = selectedExisting.id
      } else {
        const issue = makeIssue(
          "question",
          0,
          selectedCandidate.topicLabel ?? selectedCandidate.question
        )
        issues.push({
          ...issue,
          topic:
            selectedExisting?.topic ??
            selectedCandidate.topic ??
            "discovery_question",
          question: selectedCandidate.question,
        })
        focusIssueId = issue.id
      }
    }
  }

  if (!focusIssueId) {
    const openCandidates = [
      ...session.state.issues.filter(
        ({ id, status }) => status === "open" && !resolvedIssueIds.has(id)
      ),
      ...issues,
    ]
    focusIssueId =
      openCandidates.find(({ kind }) => kind === "conflict")?.id ??
      openCandidates[0]?.id ??
      null
  }

  if (
    !items.length &&
    !replacements.length &&
    !issues.length &&
    !resolvedIssues.length
  ) {
    return { operationId, accepted: true, focusIssueId, question }
  }

  const outcome = applySessionOperationResult(
    session,
    {
      version: 1,
      type: "discovery",
      projectId: session.state.projectId,
      id: operationId,
      baseRevision: session.state.revision,
      evidence,
      items,
      replacements,
      issues,
      ...(resolvedIssues.length ? { resolvedIssues } : {}),
    },
    applyAssistantProjectOperation
  )
  return {
    operationId,
    accepted: outcome.ok,
    focusIssueId: outcome.ok ? focusIssueId : null,
    question: outcome.ok ? question : null,
  }
}

type LegacyAnswer = {
  source: Exclude<ProjectEvidenceSource, { type: "document-block" }>
  scoped: boolean
}

function legacyUpdate(
  session: ProjectSession,
  input: z.infer<typeof projectUpdateSchema>,
  operationId: string,
  answer: LegacyAnswer | undefined,
  itemIds: Map<string, string>
): ProjectUpdateResult {
  const revision = session.state.revision
  const fields = new Map<string, ProjectField>()
  const items: AssistantProjectOperation["items"] = []
  const issues: AssistantProjectOperation["issues"] = []
  const evidence: EvidenceInput[] = []
  let confirm: string | undefined

  for (const entry of input.fields) {
    const previous = session.fields.get(entry.key)
    const previousItem = session.state.items.find(
      ({ id }) => id === itemIds.get(entry.key)
    )
    if (
      previousItem?.status === "confirmed" ||
      previous?.status === "not_applicable"
    )
      continue
    if (fields.has(entry.key)) return { fields: [] }

    const id = `legacy:${revision}:${entry.key}`
    const normalized = entry.value
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[.!…]+$/, "")
    const exact = answer?.source.text.trim() === entry.value
    let status: ProjectField["status"] = entry.status
    if (exact && openAnswers.has(normalized)) status = "open"
    else if (
      exact &&
      answer.scoped &&
      input.fields.length === 1 &&
      entry.status === "proposed" &&
      (notApplicableAnswers.has(normalized) ||
        (normalized.split(" ").length >= 3 &&
          !/^(כן|לא|אולי|אחר|אחרת)(?:\s|[,:.!?]|$)/.test(normalized)))
    ) {
      status = notApplicableAnswers.has(normalized)
        ? "not_applicable"
        : "confirmed"
      confirm = id
    }

    const evidenceIds = []
    let sourceMessageId = null
    if (exact && (status !== "open" || openAnswers.has(normalized))) {
      const { text, ...address } = answer.source
      const start = text.indexOf(entry.value)
      const evidenceId = `${id}:answer`
      evidence.push({
        ...address,
        id: evidenceId,
        start,
        end: start + entry.value.length,
        quote: entry.value,
      })
      evidenceIds.push(evidenceId)
      sourceMessageId = address.messageId
    }

    const links = { evidenceIds, dependsOnItemIds: [] }
    if (status === "open") {
      issues.push({
        id,
        topic: entry.key,
        kind: "gap",
        description: entry.value,
        ...links,
      })
    } else {
      items.push({ id, label: entry.label, value: entry.value, ...links })
    }
    fields.set(entry.key, { ...entry, status, sourceMessageId })
  }

  if (
    fields.size === 0 ||
    !applySessionOperation(
      session,
      {
        version: 1,
        type: "propose",
        projectId: session.state.projectId,
        id: operationId,
        baseRevision: revision,
        items,
        issues,
        evidence,
      },
      applyAssistantProjectOperation
    )
  )
    return { fields: [] }

  if (confirm) {
    applySessionOperation(
      session,
      {
        version: 1,
        type: "confirm",
        projectId: session.state.projectId,
        id: `legacy:confirm:${revision}`,
        baseRevision: session.state.revision,
        itemId: confirm,
      },
      applyHumanProjectOperation
    )
  }

  for (const [key, field] of fields) {
    session.fields.set(key, field)
    itemIds.set(key, `legacy:${revision}:${key}`)
  }
  return { fields: [...fields.values()] }
}

/**
 * Validates and projects a single end-of-interview transcript extraction into
 * canonical project state: strict client-quote verification, superseded item
 * invalidation with preserved evidence, unknown/deferred issue status mapping,
 * and preservation of existing human-confirmed or human-corrected items.
 */
export function applyTranscriptExtraction(
  session: ProjectSession,
  extraction: TranscriptExtraction,
  toolCallId: string
): ChatProposalResult {
  const operationId = operationIdForCall(toolCallId)
  if (!operationId || !session.sources.length) {
    return { operationId: operationId ?? "", accepted: false }
  }

  const normalize = (value: string) =>
    value.toLowerCase().replace(/\s+/g, " ").trim()

  const findQuote = (quote: string) => {
    const trimmed = quote.trim()
    if (!trimmed) return undefined
    for (let i = session.sources.length - 1; i >= 0; i -= 1) {
      const source = session.sources[i]
      const start = source.text.indexOf(trimmed)
      if (start !== -1) {
        const { text: _text, ...address } = source
        void _text
        return {
          ...address,
          quote: trimmed,
          start,
          end: start + trimmed.length,
        }
      }
    }
    return undefined
  }

  const evidenceById = new Map(
    session.state.evidence.map((entry) => [entry.id, entry.quote])
  )
  const existingActiveItems = session.state.items.filter(
    ({ status }) => status !== "invalidated"
  )
  const matchesExistingItem = (
    label: string,
    value: string,
    quote?: string
  ) => {
    const normLabel = normalize(label)
    const normValue = normalize(value)
    const normQuote = quote ? normalize(quote) : undefined
    return existingActiveItems.some((item) => {
      if (normalize(item.label) === normLabel) return true
      if (normalize(item.value) === normValue) return true
      if (
        normQuote &&
        item.status === "confirmed" &&
        item.evidenceIds.some(
          (id) => normalize(evidenceById.get(id) ?? "") === normQuote
        )
      ) {
        return true
      }
      return false
    })
  }

  const proposeEvidence: EvidenceInput[] = []
  const proposeItems: z.infer<typeof itemDraft>[] = []
  const proposeIssues: ProjectIssueDraft[] = []
  const replaceEvidence: EvidenceInput[] = []
  const replacements: { itemId: string; item: z.infer<typeof itemDraft> }[] = []
  const statusTransitions: {
    issueId: string
    status: "unknown" | "deferred"
  }[] = []
  const seenItemKeys = new Set<string>()
  const supersededActiveKeys = new Set<string>()
  let skippedExisting = 0
  let rejectedQuotes = 0

  for (const [index, entry] of extraction.superseded.entries()) {
    const oldSpan = findQuote(entry.oldQuote)
    const newSpan = findQuote(entry.newQuote)
    if (
      !oldSpan ||
      !newSpan ||
      normalize(entry.oldValue) === normalize(entry.newValue)
    ) {
      rejectedQuotes += 1
      continue
    }
    const label = normalize(entry.label)
    const oldValue = normalize(entry.oldValue)
    const newValue = normalize(entry.newValue)
    const existingTarget = existingActiveItems.find(
      (item) =>
        normalize(item.label) === label &&
        normalize(item.value) === oldValue &&
        item.evidenceIds.some((id) => {
          const quote = evidenceById.get(id)
          return (
            quote &&
            (oldSpan.quote.includes(quote) || quote.includes(oldSpan.quote))
          )
        })
    )
    if (
      existingActiveItems.some(
        (item) =>
          normalize(item.label) === label &&
          (item !== existingTarget ||
            item.status !== "proposed" ||
            item.decisionOperationId)
      ) ||
      (!existingTarget &&
        matchesExistingItem(entry.label, entry.oldValue, entry.oldQuote)) ||
      supersededActiveKeys.has(label)
    ) {
      skippedExisting += 1
      supersededActiveKeys.add(label)
      supersededActiveKeys.add(newValue)
      continue
    }
    const oldEvId = discoveryChildId(toolCallId, "sup-old-ev", index)
    const newEvId = discoveryChildId(toolCallId, "sup-new-ev", index)
    const oldItemId =
      existingTarget?.id ?? discoveryChildId(toolCallId, "sup-old", index)
    const newItemId = discoveryChildId(toolCallId, "sup-new", index)
    if (!existingTarget) {
      proposeEvidence.push({ id: oldEvId, ...oldSpan })
      proposeItems.push({
        id: oldItemId,
        label: entry.label,
        value: entry.oldValue,
        basis: oldSpan.quote.includes(entry.oldValue)
          ? "stated"
          : "interpretation",
        evidenceIds: [oldEvId],
        dependsOnItemIds: [],
      })
    }
    replaceEvidence.push({ id: newEvId, ...newSpan })
    replacements.push({
      itemId: oldItemId,
      item: {
        id: newItemId,
        label: entry.label,
        value: entry.newValue,
        basis: newSpan.quote.includes(entry.newValue)
          ? "stated"
          : "interpretation",
        evidenceIds: [newEvId],
        dependsOnItemIds: [],
      },
    })
    supersededActiveKeys.add(label)
    supersededActiveKeys.add(newValue)
  }

  for (const [index, req] of extraction.requirements.entries()) {
    const normLabel = normalize(req.label)
    const normValue = normalize(req.value)
    if (
      supersededActiveKeys.has(normLabel) ||
      supersededActiveKeys.has(normValue)
    ) {
      continue
    }
    const batchKey = `${normLabel}::${normValue}`
    if (seenItemKeys.has(batchKey)) continue
    const spanMatch = findQuote(req.quote)
    if (!spanMatch) {
      rejectedQuotes += 1
      continue
    }
    if (matchesExistingItem(req.label, req.value, req.quote)) {
      skippedExisting += 1
      continue
    }
    seenItemKeys.add(batchKey)
    const evId = discoveryChildId(toolCallId, "req-ev", index)
    proposeEvidence.push({ id: evId, ...spanMatch })
    const directlyStated =
      req.kind === "paraphrased" ||
      (req.kind === "stated" && req.value.trim() === spanMatch.quote)
    proposeItems.push({
      id: discoveryChildId(toolCallId, "req", index),
      label: req.label,
      value: req.value,
      basis: directlyStated ? "stated" : "interpretation",
      evidenceIds: [evId],
      dependsOnItemIds: [],
    })
  }

  const existingIssueTopics = new Set(
    session.state.issues
      .filter(({ status }) => status !== "invalidated")
      .map(({ topic }) => normalize(topic))
  )
  const existingIssueLabels = new Set(
    session.state.issues
      .filter(({ status }) => status !== "invalidated")
      .map(({ description }) => normalize(description))
  )

  for (const [index, decision] of extraction.unresolvedDecisions.entries()) {
    const topic =
      decision.topic.replace(/[^a-zA-Z0-9:_-]/g, "_").slice(0, 60) ||
      `gap_${index}`
    const normTopic = normalize(topic)
    const normLabel = normalize(decision.label)
    if (
      existingIssueTopics.has(normTopic) ||
      existingIssueLabels.has(normLabel)
    ) {
      skippedExisting += 1
      continue
    }
    existingIssueTopics.add(normTopic)
    existingIssueLabels.add(normLabel)
    const issueId = discoveryChildId(toolCallId, "issue", index)
    const evIds: string[] = []
    if (decision.quote) {
      const spanMatch = findQuote(decision.quote)
      if (spanMatch) {
        const evId = discoveryChildId(toolCallId, "issue-ev", index)
        proposeEvidence.push({ id: evId, ...spanMatch })
        evIds.push(evId)
      }
    }
    proposeIssues.push({
      id: issueId,
      topic,
      kind: decision.kind,
      description: decision.label,
      evidenceIds: evIds,
      dependsOnItemIds: [],
    })
    if (decision.status === "unknown" || decision.status === "deferred") {
      statusTransitions.push({ issueId, status: decision.status })
    }
  }

  let applied = false
  if (proposeItems.length > 0 || proposeIssues.length > 0) {
    applied = applySessionOperation(
      session,
      {
        version: 1,
        projectId: session.state.projectId,
        id: operationId,
        baseRevision: session.state.revision,
        type: "propose",
        evidence: proposeEvidence.slice(0, 32),
        items: proposeItems.slice(0, 32),
        issues: proposeIssues.slice(0, 32),
      },
      applyAssistantProjectOperation
    )
    if (!applied) {
      return { operationId, accepted: false }
    }
  }

  if (replacements.length > 0) {
    const replaced = applySessionOperation(
      session,
      {
        version: 1,
        projectId: session.state.projectId,
        id: `${operationId}:replace`,
        baseRevision: session.state.revision,
        type: "discovery",
        evidence: replaceEvidence.slice(0, 32),
        items: [],
        replacements: replacements.slice(0, 16),
        issues: [],
      },
      applyAssistantProjectOperation
    )
    applied ||= replaced
  }

  for (const [index, transition] of statusTransitions.entries()) {
    applySessionOperation(
      session,
      {
        version: 1,
        projectId: session.state.projectId,
        id: `${operationId}:status:${index}`,
        baseRevision: session.state.revision,
        type: "set-issue-status",
        issueId: transition.issueId,
        status: transition.status,
        evidence: [],
      },
      applyHumanProjectOperation
    )
  }

  const accepted = applied || (skippedExisting > 0 && rejectedQuotes === 0)
  return { operationId, accepted }
}

export function replayProjectSession(
  messages: readonly ChatUIMessage[],
  decisions: readonly LocalProjectDecision[] = []
): ProjectSession {
  const firstUserId = messages.find(({ role }) => role === "user")?.id
  const projectId = stableId.safeParse(firstUserId)
  const session: ProjectSession = {
    fields: new Map(),
    decisionItemIds: new Map(),
    updates: new Map(),
    state: createProjectState(projectId.success ? projectId.data : "empty"),
    sources: [],
    validDecisions: true,
    validTranscript: messages.length === 0 || projectId.success,
  }

  const messageIds = new Set<string>()
  const toolCallIds = new Set<string>()
  for (const message of messages) {
    if (
      !stableId.safeParse(message.id).success ||
      messageIds.has(message.id) ||
      message.role === "system"
    ) {
      session.validTranscript = false
    }
    messageIds.add(message.id)
    for (const part of message.parts) {
      if (!("toolCallId" in part)) continue
      if (message.role !== "assistant" || toolCallIds.has(part.toolCallId)) {
        session.validTranscript = false
      }
      toolCallIds.add(part.toolCallId)
    }
  }
  if (!session.validTranscript) return session

  const legacyItems = new Map<string, string>()
  let answer: LegacyAnswer | undefined
  let decisionIndex = 0
  let seenCanonical = false
  function anchorDecisions(toolCallId: string, operationId: string) {
    session.lastToolCallId = toolCallId
    session.lastToolOperationId = operationId
    while (decisions[decisionIndex]?.afterOperationId === operationId) {
      const { operation } = decisions[decisionIndex++]
      if (
        !operation.id.startsWith("decision:") ||
        ("evidence" in operation && operation.evidence?.length) ||
        ("evidenceIds" in operation && operation.evidenceIds.length) ||
        !applySessionOperation(session, operation, applyHumanProjectOperation)
      )
        session.validDecisions = false
    }
  }

  for (const message of messages) {
    if (message.role === "user") {
      const sources = message.parts.flatMap(
        (part, partIndex): LegacyAnswer["source"][] =>
          part.type === "text"
            ? [
                {
                  type: "user-text",
                  messageId: message.id,
                  partIndex,
                  text: part.text,
                },
              ]
            : []
      )
      session.sources.push(...sources)
      answer =
        sources.length === 1 ? { source: sources[0], scoped: false } : undefined
      continue
    }

    for (const part of message.parts) {
      if (part.type === "tool-ask_user") {
        answer = undefined
        if (
          part.state !== "output-available" ||
          part.providerExecuted ||
          part.approval
        )
          continue
        const questions = part.input.questions
        if (
          part.output.length !== questions.length ||
          part.output.some(
            (entry, index) => entry.question !== questions[index].question
          )
        )
          continue

        for (const [answerIndex, entry] of part.output.entries()) {
          if (!entry.answer.trim()) continue
          const source: LegacyAnswer["source"] = {
            type: "questionnaire-answer",
            messageId: message.id,
            toolCallId: part.toolCallId,
            answerIndex,
            text: entry.answer,
          }
          session.sources.push(source)
          if ("issueId" in part.input) {
            const { issueId } = part.input
            const issue = session.state.issues.find(({ id }) => id === issueId)
            const operationId = operationIdForCall(part.toolCallId)
            if (issue?.status !== "open" || !operationId) continue

            const value = entry.answer.trim()
            const discoveryQuestion = session.state.journal.some(
              ({ operation }) =>
                operation.type === "discovery" &&
                operation.issues.some(({ id }) => id === issueId)
            )
            const normalized = normalizeShortAnswer(value)
            const leading = discoveryQuestion
              ? normalizeShortAnswer(value.split(/[.!?…\n]/u, 1)[0])
              : normalized
            const status =
              entry.action ??
              (openAnswers.has(leading)
                ? "unknown"
                : notApplicableAnswers.has(normalized)
                  ? "not_applicable"
                  : normalized === "לדחות להמשך"
                    ? "deferred"
                    : undefined)
            const { text, ...address } = source
            const start = text.indexOf(value)
            const quote = value.slice(0, 4000)
            let evidenceId = `answer:${session.state.revision}`
            for (
              let suffix = 1;
              session.state.evidence.some(({ id }) => id === evidenceId);
              suffix++
            ) {
              evidenceId = `answer:${session.state.revision}:${suffix}`
            }
            const evidence = [
              {
                ...address,
                id: evidenceId,
                quote,
                start,
                end: start + quote.length,
              },
            ]
            const accepted = applySessionOperation(
              session,
              {
                version: 1,
                projectId: session.state.projectId,
                id: operationId,
                baseRevision: session.state.revision,
                issueId,
                evidence,
                ...(status
                  ? { type: "set-issue-status", status }
                  : {
                      type: "answer-issue",
                      ...(discoveryQuestion
                        ? {}
                        : { value: value.slice(0, 600) }),
                      evidenceIds: [evidence[0].id],
                    }),
              },
              applyHumanProjectOperation
            )
            if (accepted) anchorDecisions(part.toolCallId, operationId)
            continue
          }
          // Historical calls did not carry item links. Scope compatibility to
          // one answered choice and the first single-field update that follows.
          if (questions.length === 1) {
            answer = {
              source,
              scoped:
                questions[0].choices.filter((choice) => choice === entry.answer)
                  .length === 1,
            }
          }
        }
      }

      if (
        part.type !== "tool-update_project_state" ||
        part.state !== "output-available"
      )
        continue

      const operationId = operationIdForCall(part.toolCallId)
      const revision = session.state.revision
      const legacy = projectUpdateSchema.safeParse(part.input)
      if (legacy.success) {
        session.updates.set(
          part,
          !seenCanonical && operationId
            ? legacyUpdate(
                session,
                legacy.data,
                operationId,
                part.approval ? undefined : answer,
                legacyItems
              )
            : { fields: [] }
        )
      } else {
        seenCanonical = true
        const output = chatProposalResultSchema.safeParse(part.output)
        const extracted = transcriptExtractionSchema.safeParse(part.input)
        const discovery = discoveryTurnSchema.safeParse(part.input)
        const result =
          output.success &&
          output.data.accepted &&
          output.data.operationId === operationId
            ? extracted.success
              ? applyTranscriptExtraction(
                  session,
                  extracted.data,
                  part.toolCallId
                )
              : discovery.success
                ? applyDiscoveryTurn(session, discovery.data, part.toolCallId)
                : applyChatProposal(session, part.input, part.toolCallId)
            : { operationId, accepted: false }
        session.updates.set(part, result)
      }
      answer = undefined

      if (!operationId || session.state.revision === revision) continue
      anchorDecisions(part.toolCallId, operationId)
    }
    if (answer?.source.messageId !== message.id) answer = undefined
  }

  session.validDecisions &&= decisionIndex === decisions.length
  for (const [key, field] of session.fields) {
    const item = session.state.items.find(
      ({ id }) => id === legacyItems.get(key)
    )
    if (!item) continue
    if (item.status === "invalidated") {
      session.fields.delete(key)
      continue
    }
    session.decisionItemIds.set(key, item.id)
    if (item.decisionOperationId?.startsWith("decision:")) {
      session.fields.set(key, {
        ...field,
        value: item.value,
        status: "confirmed",
        sourceMessageId: item.evidenceIds.length ? field.sourceMessageId : null,
      })
    }
  }
  for (const item of session.state.items) {
    if (item.id.startsWith("legacy:") || item.status === "invalidated") continue
    const source = session.state.evidence.find(({ id }) =>
      item.evidenceIds.includes(id)
    )
    const key = `item:${item.id}`
    session.decisionItemIds.set(key, item.id)
    session.fields.set(key, {
      key,
      label: item.label,
      value: item.value,
      status: item.status,
      basis: item.basis,
      sourceMessageId:
        source && "messageId" in source ? source.messageId : null,
    })
  }
  for (const issue of session.state.issues) {
    if (issue.id.startsWith("legacy:") || issue.status !== "open") continue
    const key = `issue:${issue.id}`
    session.fields.set(key, {
      key,
      label: issue.kind === "conflict" ? "סתירה לבדיקה" : "מידע חסר",
      value: issue.description,
      status: "open",
      sourceMessageId: null,
    })
  }
  return session
}

export function readProjectState(messages: readonly ChatUIMessage[]) {
  return { fields: [...replayProjectSession(messages).fields.values()] }
}
