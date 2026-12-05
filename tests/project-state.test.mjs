import assert from "node:assert/strict"
import { test } from "node:test"

import {
  applyAssistantProjectOperation,
  applyHumanProjectOperation,
  createProjectState,
  replayProjectJournal,
} from "../lib/project-state.ts"

const answer = "🔧 נישאר בדירה. התקציב הוא 50,000 ₪."
const context = {
  projectId: "renovation",
  sources: [
    { type: "user-text", messageId: "answer", partIndex: 1, text: answer },
    {
      type: "questionnaire-answer",
      messageId: "questionnaire",
      toolCallId: "when",
      answerIndex: 0,
      text: "בחודש יוני",
    },
    {
      type: "document-block",
      documentId: "quote",
      blockId: "page-2",
      locator: "עמוד 2",
      text: "סה״כ 50,000 ₪",
    },
  ],
}

const envelope = (id, baseRevision) => ({
  version: 1,
  projectId: context.projectId,
  id,
  baseRevision,
})
const item = (id, value, evidenceIds = [], dependsOnItemIds = []) => ({
  id,
  label: id,
  value,
  evidenceIds,
  dependsOnItemIds,
})
const userSpan = (id, quote) => {
  const start = answer.indexOf(quote)
  return {
    id,
    type: "user-text",
    messageId: "answer",
    partIndex: 1,
    start,
    end: start + quote.length,
    quote,
  }
}
const occupancy = userSpan("occupancy-span", "נישאר בדירה")
const budget = userSpan("budget-span", "50,000 ₪")
const questionnaire = {
  id: "when-span",
  type: "questionnaire-answer",
  messageId: "questionnaire",
  toolCallId: "when",
  answerIndex: 0,
  start: 0,
  end: "בחודש יוני".length,
  quote: "בחודש יוני",
}
const document = {
  id: "quote-span",
  type: "document-block",
  documentId: "quote",
  blockId: "page-2",
  start: "סה״כ ".length,
  end: "סה״כ 50,000 ₪".length,
  quote: "50,000 ₪",
}
const proposal = {
  ...envelope("proposal", 0),
  type: "propose",
  evidence: [occupancy, budget, questionnaire, document],
  items: [
    item("occupancy", occupancy.quote, [occupancy.id]),
    item("budget", budget.quote, [budget.id, document.id]),
    item("schedule", questionnaire.quote, [questionnaire.id], ["occupancy"]),
    item("handover", "בסוף יוני", [], ["schedule"]),
  ],
  issues: [
    {
      id: "handover-gap",
      topic: "handover",
      kind: "gap",
      description: "מועד מסירה מדויק",
      evidenceIds: [],
      dependsOnItemIds: ["handover"],
    },
  ],
}

function accepted(result) {
  assert.equal(result.ok, true, result.error)
  return result.state
}

function reject(apply, state, input, error, sources = context) {
  const before = structuredClone(state)
  const result = apply(state, input, sources)
  assert.equal(result.ok, false)
  assert.equal(result.error, error)
  assert.equal(result.state, state)
  assert.deepEqual(state, before)
}

test("one answer supports distinct scoped proposals and other source variants", () => {
  const initial = createProjectState(context.projectId)
  const state = accepted(
    applyAssistantProjectOperation(initial, proposal, context)
  )

  assert.equal(initial.revision, 0)
  assert.equal(initial.evidence.length, 0)
  assert.equal(state.revision, 1)
  assert.ok(occupancy.end <= budget.start)
  assert.deepEqual(state.evidence, [
    occupancy,
    budget,
    questionnaire,
    { ...document, locator: "עמוד 2" },
  ])
  assert.deepEqual(
    state.items.map(({ status }) => status),
    Array(4).fill("proposed")
  )
  assert.equal(state.issues[0].status, "open")
})

test("invalid batches leave all state untouched", () => {
  const initial = createProjectState(context.projectId)
  for (const [badEvidence, finalEvidence] of [
    [{ ...budget, partIndex: 0 }, document],
    [{ ...budget, start: budget.start - 1 }, document],
    [{ ...budget, end: answer.length + 1 }, document],
    [{ ...budget, quote: "different" }, document],
    [budget, { ...document, blockId: "page-1" }],
    [{ ...questionnaire, answerIndex: 1 }, document],
    [{ ...questionnaire, toolCallId: "other" }, document],
    [{ ...budget, messageId: "questionnaire" }, document],
  ]) {
    reject(
      applyAssistantProjectOperation,
      initial,
      {
        ...proposal,
        evidence: [occupancy, badEvidence, finalEvidence],
      },
      "invalid-evidence"
    )
  }
  reject(
    applyAssistantProjectOperation,
    initial,
    proposal,
    "invalid-evidence",
    {
      ...context,
      sources: [...context.sources, context.sources[0]],
    }
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      items: [
        ...proposal.items,
        item("missing", "value", ["unknown-evidence"]),
      ],
    },
    "missing-reference"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      items: [
        ...proposal.items,
        item("missing", "value", [], ["unknown-item"]),
      ],
    },
    "missing-reference"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      items: [...proposal.items, item("cycle", "value", [], ["cycle"])],
    },
    "invalid-transition"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      evidence: [...proposal.evidence, occupancy],
    },
    "duplicate-id"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      issues: [{ ...proposal.issues[0], id: "occupancy" }],
    },
    "duplicate-id"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      baseRevision: 1,
    },
    "stale-revision"
  )
  reject(
    applyAssistantProjectOperation,
    initial,
    {
      ...proposal,
      projectId: "another",
    },
    "wrong-project"
  )
})

test("assistant proposals cannot overwrite items or claim human authority", () => {
  const state = accepted(
    applyAssistantProjectOperation(
      createProjectState(context.projectId),
      proposal,
      context
    )
  )
  const confirm = {
    ...envelope("confirm", 1),
    type: "confirm",
    itemId: "occupancy",
  }
  const confirmed = accepted(
    applyHumanProjectOperation(state, confirm, context)
  )
  reject(applyAssistantProjectOperation, state, confirm, "invalid-operation")
  const replacement = {
    ...envelope("replacement", 2),
    type: "propose",
    evidence: [],
    items: [item("occupancy", "נעבור")],
    issues: [],
  }
  reject(applyAssistantProjectOperation, confirmed, replacement, "duplicate-id")
  reject(
    applyAssistantProjectOperation,
    confirmed,
    {
      ...replacement,
      items: [{ ...item("another", "נעבור"), status: "confirmed" }],
    },
    "invalid-operation"
  )
  reject(
    applyAssistantProjectOperation,
    confirmed,
    {
      ...replacement,
      authority: "human",
    },
    "invalid-operation"
  )
})

test("trusted correction retains evidence, invalidates dependent conclusions and replays", () => {
  const proposed = accepted(
    applyAssistantProjectOperation(
      createProjectState(context.projectId),
      proposal,
      context
    )
  )
  const confirmed = accepted(
    applyHumanProjectOperation(
      proposed,
      {
        ...envelope("confirm-schedule", 1),
        type: "confirm",
        itemId: "schedule",
      },
      context
    )
  )
  const correction = {
    ...envelope("correction", 2),
    type: "correct",
    itemId: "occupancy",
    value: "נעבור בזמן העבודות",
    evidence: [],
    evidenceIds: [],
  }
  reject(
    applyHumanProjectOperation,
    confirmed,
    {
      ...correction,
      evidence: [{ ...budget, id: "new-evidence" }],
      evidenceIds: ["missing"],
    },
    "missing-reference"
  )
  const state = accepted(
    applyHumanProjectOperation(confirmed, correction, context)
  )
  assert.equal(state.revision, 3)
  assert.deepEqual(state.evidence, proposed.evidence)
  assert.deepEqual(
    state.items.map(({ id, status }) => [id, status]),
    [
      ["occupancy", "confirmed"],
      ["budget", "proposed"],
      ["schedule", "invalidated"],
      ["handover", "invalidated"],
    ]
  )
  assert.equal(state.items[0].value, correction.value)
  assert.equal(state.items[0].decisionOperationId, correction.id)
  assert.equal(state.issues[0].status, "invalidated")
  assert.equal(confirmed.items[2].status, "confirmed")
  assert.equal(
    accepted(applyAssistantProjectOperation(state, proposal, context)),
    state
  )
  assert.equal(
    accepted(applyHumanProjectOperation(state, correction, context)),
    state
  )
  reject(
    applyHumanProjectOperation,
    state,
    { ...correction, value: "different" },
    "duplicate-id"
  )
  reject(
    applyHumanProjectOperation,
    state,
    { ...correction, id: "new" },
    "stale-revision"
  )
  const journal = JSON.parse(
    JSON.stringify([...state.journal, state.journal[0]])
  )
  assert.deepEqual(accepted(replayProjectJournal(context, journal)), state)
  const badReplay = replayProjectJournal(context, [
    ...journal,
    {
      authority: "assistant",
      operation: correction,
    },
  ])
  assert.deepEqual(badReplay, { ok: false, state, error: "invalid-operation" })
})
