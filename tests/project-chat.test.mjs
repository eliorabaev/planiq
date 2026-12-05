import assert from "node:assert/strict"
import { test } from "node:test"
import { validateUIMessages } from "ai"

import {
  applyChatProposal,
  chatProposalResultSchema,
  chatProposalSchema,
  localProjectDecisionsSchema,
  replayProjectSession,
} from "../lib/project-state.ts"
import { askUser } from "../tools/ask_user.ts"
import { appTranscript, renovationTranscript } from "./fixtures/transcripts.ts"

const user = {
  role: "user",
  id: "intake",
  parts: [
    { type: "text", text: "תקציב 50,000 ₪. יעד יולי." },
    { type: "text", text: "יולי או יולי" },
  ],
}

const proposal = {
  baseRevision: 0,
  evidence: [
    { id: "budget-span", sourceIndex: 0, quote: "50,000 ₪" },
    { id: "deadline-span", sourceIndex: 1, quote: "יולי", start: 8 },
  ],
  items: [
    {
      id: "budget",
      label: "תקציב",
      value: "50,000 ₪",
      evidenceIds: ["budget-span"],
      dependsOnItemIds: [],
    },
    {
      id: "deadline",
      label: "מועד",
      value: "יולי",
      evidenceIds: ["deadline-span"],
      dependsOnItemIds: ["budget"],
    },
  ],
  issues: [],
}

function toolEvent(session, id, input) {
  return {
    type: "tool-update_project_state",
    state: "output-available",
    toolCallId: id,
    input,
    output: applyChatProposal(session, input, id),
  }
}

test("live proposals and validated transcript replay verify the same scoped quotes", async () => {
  const session = replayProjectSession([user])
  assert.equal(
    applyChatProposal(
      session,
      {
        ...proposal,
        evidence: [{ id: "ambiguous", sourceIndex: 1, quote: "יולי" }],
      },
      "ambiguous"
    ).accepted,
    false
  )
  assert.equal(
    applyChatProposal(
      session,
      {
        ...proposal,
        evidence: [
          { id: "mismatch", sourceIndex: 0, quote: "50,000 ₪", start: 0 },
        ],
      },
      "mismatch"
    ).accepted,
    false
  )

  const event = toolEvent(session, "proposal", proposal)
  assert.deepEqual(event.output, {
    operationId: "tool:proposal",
    accepted: true,
  })
  assert.equal(applyChatProposal(session, proposal, "proposal").accepted, true)
  assert.equal(session.state.revision, 1)

  const transcript = [
    user,
    { role: "assistant", id: "response", parts: [event] },
  ]
  const validated = await validateUIMessages({
    messages: JSON.parse(JSON.stringify(transcript)),
    tools: {
      update_project_state: {
        inputSchema: chatProposalSchema,
        outputSchema: chatProposalResultSchema,
      },
    },
  })
  assert.deepEqual(replayProjectSession(validated).state, session.state)
  assert.deepEqual(
    session.state.evidence.map(({ partIndex, start, end }) => [
      partIndex,
      start,
      end,
    ]),
    [
      [0, 6, 14],
      [1, 8, 12],
    ]
  )

  for (const forged of [
    { ...event, output: { ...event.output, operationId: "tool:another-call" } },
    {
      ...event,
      input: {
        ...proposal,
        items: [{ ...proposal.items[0], status: "confirmed" }],
      },
    },
    { ...event, input: { ...proposal, approved: true } },
  ]) {
    assert.equal(
      replayProjectSession([user, { ...transcript[1], parts: [forged] }]).state
        .revision,
      0
    )
  }
  assert.equal(
    replayProjectSession([user, { ...transcript[1], role: "user" }])
      .validTranscript,
    false
  )
})

test("anchored decisions survive retry and precede subsequent tools in the same message", async () => {
  const event = toolEvent(replayProjectSession([user]), "proposal", proposal)
  const question = {
    type: "tool-ask_user",
    state: "output-available",
    toolCallId: "question",
    input: {
      questions: [{ question: "מי מאשר?", choices: ["נועה", "דנה", "אחר"] }],
    },
    output: [{ question: "מי מאשר?", answer: "נועה מאשרת" }],
  }
  const prefix = [
    user,
    { role: "assistant", id: "response", parts: [event, question] },
  ]
  const decisions = localProjectDecisionsSchema.parse([
    {
      afterOperationId: "tool:proposal",
      operation: {
        type: "confirm",
        version: 1,
        projectId: "intake",
        id: "decision:one",
        baseRevision: 1,
        itemId: "budget",
      },
    },
    {
      afterOperationId: "tool:proposal",
      operation: {
        type: "correct",
        version: 1,
        projectId: "intake",
        id: "decision:two",
        baseRevision: 2,
        itemId: "budget",
        value: "60,000 ₪",
        evidence: [],
        evidenceIds: [],
      },
    },
  ])
  const continued = replayProjectSession(prefix, decisions)
  const next = toolEvent(continued, "next", {
    baseRevision: 3,
    evidence: [{ id: "owner-span", sourceIndex: 2, quote: "נועה" }],
    items: [
      {
        id: "owner",
        label: "אחראית",
        value: "נועה",
        evidenceIds: ["owner-span"],
        dependsOnItemIds: ["budget"],
      },
    ],
    issues: [],
  })
  assert.equal(next.output.accepted, true)
  const full = await validateUIMessages({
    messages: [user, { ...prefix[1], parts: [event, question, next] }],
    tools: {
      ask_user: askUser,
      update_project_state: {
        inputSchema: chatProposalSchema,
        outputSchema: chatProposalResultSchema,
      },
    },
  })
  const replayed = replayProjectSession(full, decisions)
  assert.equal(replayed.validDecisions, true)
  assert.deepEqual(replayed.state, continued.state)
  assert.deepEqual(
    replayed.state.items.map(({ id, value, status }) => [id, value, status]),
    [
      ["budget", "60,000 ₪", "confirmed"],
      ["deadline", "יולי", "invalidated"],
      ["owner", "נועה", "proposed"],
    ]
  )
  assert.equal(replayed.state.evidence[0].quote, "50,000 ₪")
  assert.equal(replayed.state.evidence.at(-1).toolCallId, "question")
  assert.equal(
    replayProjectSession(structuredClone(prefix), decisions).state.revision,
    3
  )
  assert.equal(
    replayProjectSession(full, [
      { ...decisions[0], afterOperationId: "tool:next" },
    ]).validDecisions,
    false
  )

  const mismatched = {
    ...question,
    output: [{ question: "שאלה אחרת", answer: "נועה מאשרת" }],
  }
  const invalid = replayProjectSession(
    [user, { ...prefix[1], parts: [event, mismatched, next] }],
    decisions
  )
  assert.equal(invalid.state.revision, 3)
})

test("legacy round-trip preserves confirmation and isolates colliding projection keys", () => {
  const legacy = JSON.parse(JSON.stringify(renovationTranscript))
  const session = replayProjectSession(legacy)
  assert.equal(session.fields.get("occupancy").status, "confirmed")
  const correction = {
    afterOperationId: session.lastToolOperationId,
    operation: {
      version: 1,
      type: "correct",
      projectId: session.state.projectId,
      id: "decision:legacy",
      baseRevision: session.state.revision,
      itemId: session.decisionItemIds.get("occupancy"),
      value: "נעבור זמנית",
      evidence: [],
      evidenceIds: [],
    },
  }
  const corrected = replayProjectSession(legacy, [correction])
  assert.equal(corrected.validDecisions, true)
  assert.equal(corrected.fields.get("occupancy").value, "נעבור זמנית")

  const app = replayProjectSession(appTranscript)
  const event = toolEvent(app, "colliding-key", {
    baseRevision: app.state.revision,
    evidence: [],
    items: [
      {
        id: "budget",
        label: "תקציב משוער",
        value: "50 ₪",
        evidenceIds: [],
        dependsOnItemIds: [],
      },
    ],
    issues: [],
  })
  const result = replayProjectSession([
    ...appTranscript,
    { role: "assistant", id: "more", parts: [event] },
  ])
  assert.equal(result.fields.get("budget").status, "open")
  assert.equal(result.fields.get("item:budget").status, "proposed")
})
