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
  ...links,
})
const issueDraft = z.strictObject({
  id: stableId,
  topic: stableId,
  kind: z.enum(["gap", "conflict"]),
  description: textValue,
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

export const assistantProjectOperationSchema = z
  .strictObject({
    ...operationEnvelope,
    type: z.literal("propose"),
    evidence: z.array(projectEvidenceSchema).max(32),
    items: z.array(itemDraft).max(32),
    issues: z.array(issueDraft).max(32),
  })
  .refine(({ items, issues }) => items.length + issues.length > 0)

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
    value: textValue,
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
  if (operation.type === "propose") {
    const itemIds = new Set([...items, ...operation.items].map(({ id }) => id))
    const ids = [
      ...items.map(({ id }) => id),
      ...issues.map(({ id }) => id),
      ...operation.items.map(({ id }) => id),
      ...operation.issues.map(({ id }) => id),
    ]
    if (hasDuplicates(ids)) return reject("duplicate-id")
    const activeItems = new Set(
      items.filter(({ status }) => status !== "invalidated").map(({ id }) => id)
    )
    for (const { id, dependsOnItemIds, evidenceIds } of [
      ...operation.items,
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
      if (operation.items.some((item) => item.id === id)) activeItems.add(id)
    }
    items = [
      ...items,
      ...operation.items.map((item): ProjectItem => ({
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
      if (hasDuplicates(operation.evidenceIds)) return reject("duplicate-id")
      if (operation.evidenceIds.some((id) => !knownEvidence.has(id))) {
        return reject("missing-reference")
      }
      answer = { value: operation.value, evidenceIds: operation.evidenceIds }
    }
    const replyEvidence =
      answer?.evidenceIds ??
      (operation.type === "set-issue-status"
        ? operation.evidence?.map(({ id }) => id)
        : undefined)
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
type ProjectUpdateResult = z.infer<typeof projectUpdateResultSchema>
type ProjectField = ProjectUpdateResult["fields"][number]
type ProjectUpdatePart = Extract<
  ChatUIMessage["parts"][number],
  { type: "tool-update_project_state" }
>

export type ProjectSession = {
  fields: Map<string, ProjectField>
  decisionItemIds: Map<string, string>
  updates: Map<ProjectUpdatePart, ProjectUpdateResult | ChatProposalResult>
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
])
const notApplicableAnswers = new Set([
  "לא רלוונטי",
  "לא רלוונטית",
  "לא ישים",
  "לא ישימה",
  "n/a",
  "not applicable",
])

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
            const normalized = value.toLowerCase().replace(/[.!]+$/u, "")
            const status =
              entry.action ??
              (openAnswers.has(normalized)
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
                      value: value.slice(0, 600),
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
        const result =
          output.success &&
          output.data.accepted &&
          output.data.operationId === operationId
            ? applyChatProposal(session, part.input, part.toolCallId)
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
