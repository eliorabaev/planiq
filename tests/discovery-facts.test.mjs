import assert from "node:assert/strict"
import { test } from "node:test"

import {
  applyAssistantProjectOperation,
  applyDiscoveryTurn,
  applyHumanProjectOperation,
  replayProjectJournal,
  replayProjectSession,
} from "../lib/project-state.ts"
import {
  buildDeterministicStructuredBrief,
  projectBriefFacts,
} from "../lib/project-brief.ts"

const projectId = "discovery-facts"
const answerText =
  "התקציב המרבי הוא 50,000 ₪; במקום 50,000 ₪ ייקבע תקציב של 75,000 ₪, ונישאר בדירה בזמן השיפוץ."
const messages = [
  {
    id: projectId,
    role: "user",
    parts: [{ type: "text", text: answerText }],
  },
]

function newSession() {
  return replayProjectSession(messages)
}

function userEvidence(id, quote) {
  const start = answerText.indexOf(quote)
  return {
    id,
    type: "user-text",
    messageId: projectId,
    partIndex: 0,
    start,
    end: start + quote.length,
    quote,
  }
}

function accepted(result) {
  assert.equal(result.ok, true, result.error)
  return result.state
}

test("discovery facts keep exact statements and interpretations proposed", () => {
  const session = newSession()
  const result = applyDiscoveryTurn(
    session,
    {
      facts: [
        {
          label: "תקציב מרבי",
          value: "התקציב המרבי הוא 50,000 ₪",
          quote: "התקציב המרבי הוא 50,000 ₪",
          kind: "stated",
        },
        {
          label: "תנאי מגורים",
          value: "הדיירים ימשיכו להתגורר בבית",
          quote: "נישאר בדירה בזמן השיפוץ",
          kind: "stated",
        },
      ],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: {
        question: "אילו חללים ייכללו בשיפוץ?",
        choices: ["המטבח", "חדרי הרחצה"],
      },
    },
    "discovery-turn:facts-1"
  )

  assert.equal(result.accepted, true)
  assert.ok(result.focusIssueId)
  assert.deepEqual(
    session.state.items.map(({ status, basis }) => [status, basis]),
    [
      ["proposed", "stated"],
      ["proposed", "interpretation"],
    ]
  )
  assert.equal(
    session.state.issues.find(({ id }) => id === result.focusIssueId).status,
    "open"
  )

  const projection = projectBriefFacts({
    state: session.state,
    profile: "renovation",
    description: "תיאור התחלתי",
  })
  assert.deepEqual(
    projection.facts
      .filter(({ sourceRef }) => sourceRef.kind === "item")
      .map(({ authority, basis }) => [authority, basis]),
    [
      ["proposed", "stated"],
      ["proposed", "interpretation"],
    ]
  )
  const brief = buildDeterministicStructuredBrief({
    state: session.state,
    profile: "renovation",
  })
  assert.match(brief.proposals[0].text, /נמסר במפורש/u)
  assert.match(brief.proposals[1].text, /פרשנות מהשיחה/u)

  const replayed = replayProjectJournal(
    { projectId, sources: session.sources },
    session.state.journal
  )
  assert.equal(replayed.ok, true)
  assert.deepEqual(replayed.state, session.state)
})

test("new discovery tool inputs replay alongside the legacy session format", () => {
  const callId = "discovery-turn:session-replay"
  const input = {
    facts: [
      {
        label: "תקציב מרבי",
        value: "התקציב המרבי הוא 50,000 ₪",
        quote: "התקציב המרבי הוא 50,000 ₪",
        kind: "stated",
      },
    ],
    changes: [],
    ambiguities: [],
    unresolvedDecisions: [],
    nextQuestion: null,
  }
  const replayed = replayProjectSession([
    ...messages,
    {
      id: "assistant-discovery",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          toolCallId: callId,
          state: "output-available",
          input,
          output: { operationId: `tool:${callId}`, accepted: true },
        },
      ],
    },
  ])
  assert.equal(replayed.validTranscript, true)
  assert.equal(replayed.state.items.length, 1)
  assert.equal(replayed.state.items[0].basis, "stated")
  assert.equal(replayed.lastToolCallId, callId)
})

test("discovery changes replace only the explicitly targeted proposed item", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const baselineEvidence = userEvidence("baseline-evidence", "50,000 ₪")
  session.state = accepted(
    applyAssistantProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "baseline-operation",
        baseRevision: 0,
        type: "propose",
        evidence: [baselineEvidence],
        items: [
          {
            id: "budget-item",
            label: "תקציב",
            value: "50,000 ₪",
            evidenceIds: [baselineEvidence.id],
            dependsOnItemIds: [],
          },
          {
            id: "occupancy-item",
            label: "מגורים בזמן העבודות",
            value: "נישאר בדירה",
            evidenceIds: [],
            dependsOnItemIds: [],
          },
        ],
        issues: [],
      },
      context
    )
  )

  const result = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [
        {
          itemId: "budget-item",
          value: "75,000 ₪",
          quote: "במקום 50,000 ₪ ייקבע תקציב של 75,000 ₪",
        },
      ],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:change-1"
  )

  assert.equal(result.accepted, true)
  assert.equal(
    session.state.items.find(({ id }) => id === "budget-item").status,
    "invalidated"
  )
  assert.equal(
    session.state.items.find(({ id }) => id === "occupancy-item").status,
    "proposed"
  )
  assert.equal(
    session.state.items.find(
      ({ id }) => id !== "budget-item" && id !== "occupancy-item"
    ).value,
    "75,000 ₪"
  )
  const projection = projectBriefFacts({
    state: session.state,
    profile: "renovation",
    description: answerText,
  })
  assert.equal(projection.byKey.has("D0"), false)
  const replayed = replayProjectJournal(context, session.state.journal)
  assert.equal(replayed.ok, true)
  assert.deepEqual(replayed.state, session.state)
})

test("a model change cannot replace a manually confirmed item", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const evidence = userEvidence("confirmed-budget-evidence", "50,000 ₪")
  session.state = accepted(
    applyAssistantProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "confirmed-proposal",
        baseRevision: 0,
        type: "propose",
        evidence: [evidence],
        items: [
          {
            id: "confirmed-budget",
            label: "תקציב",
            value: "50,000 ₪",
            evidenceIds: [evidence.id],
            dependsOnItemIds: [],
          },
        ],
        issues: [],
      },
      context
    )
  )
  session.state = accepted(
    applyHumanProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "decision:confirm-budget",
        baseRevision: 1,
        type: "confirm",
        itemId: "confirmed-budget",
      },
      context
    )
  )

  const result = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [
        {
          itemId: "confirmed-budget",
          value: "75,000 ₪",
          quote: "במקום 50,000 ₪ ייקבע תקציב של 75,000 ₪",
        },
      ],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:change-confirmed"
  )

  assert.equal(result.accepted, true)
  assert.equal(
    session.state.items.find(({ id }) => id === "confirmed-budget").value,
    "50,000 ₪"
  )
  assert.equal(
    session.state.items.find(({ id }) => id === "confirmed-budget").status,
    "confirmed"
  )
  assert.equal(
    session.state.issues.some(
      ({ kind, status }) => kind === "conflict" && status === "open"
    ),
    true
  )
  const replayed = replayProjectJournal(context, session.state.journal)
  assert.equal(replayed.ok, true)
  assert.deepEqual(replayed.state, session.state)
})

test("a meaningful prior quote can ground an explicit partial replacement", () => {
  const opening = "אנחנו רוצים לשלוח תזכורות ב-SMS"
  const correction = "במקום SMS נשלח עדכונים בתוך האפליקציה."
  const smsSession = replayProjectSession([
    {
      id: "sms-project",
      role: "user",
      parts: [{ type: "text", text: opening }],
    },
    {
      id: "sms-correction",
      role: "user",
      parts: [{ type: "text", text: correction }],
    },
  ])
  const oldEvidence = {
    type: "user-text",
    messageId: "sms-project",
    partIndex: 0,
    id: "sms-original-evidence",
    start: 0,
    end: opening.length,
    quote: opening,
  }
  smsSession.state = accepted(
    applyAssistantProjectOperation(
      smsSession.state,
      {
        version: 1,
        projectId: "sms-project",
        id: "sms-original-proposal",
        baseRevision: 0,
        type: "propose",
        evidence: [oldEvidence],
        items: [
          {
            id: "sms-reminder",
            label: "ערוץ התזכורות",
            value: opening,
            evidenceIds: [oldEvidence.id],
            dependsOnItemIds: [],
          },
          {
            id: "unrelated-scope",
            label: "היקף",
            value: "אפליקציה לניהול תורים",
            evidenceIds: [],
            dependsOnItemIds: [],
          },
        ],
        issues: [],
      },
      { projectId: "sms-project", sources: smsSession.sources }
    )
  )

  const result = applyDiscoveryTurn(
    smsSession,
    {
      facts: [],
      changes: [
        {
          itemId: "sms-reminder",
          value: "נשלח עדכונים בתוך האפליקציה",
          quote: correction,
          priorQuote: "SMS",
        },
      ],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:sms-change"
  )
  assert.equal(result.accepted, true)
  assert.equal(
    smsSession.state.items.find(({ id }) => id === "sms-reminder").status,
    "invalidated"
  )
  assert.equal(
    smsSession.state.items.find(({ id }) => id === "unrelated-scope").status,
    "proposed"
  )
  const projection = projectBriefFacts({
    state: smsSession.state,
    profile: "generic",
    description: opening,
  })
  assert.doesNotMatch(JSON.stringify(projection.facts), /SMS/)
  assert.ok(
    smsSession.state.evidence.some(({ quote }) => quote.includes("SMS"))
  )
})

test("replacing a proposal does not invalidate a confirmed dependent item", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const evidence = userEvidence("dependent-budget-evidence", "50,000 ₪")
  session.state = accepted(
    applyAssistantProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "dependent-proposal",
        baseRevision: 0,
        type: "propose",
        evidence: [evidence],
        items: [
          {
            id: "proposed-budget",
            label: "תקציב",
            value: "50,000 ₪",
            evidenceIds: [evidence.id],
            dependsOnItemIds: [],
          },
          {
            id: "confirmed-plan",
            label: "תוכנית עבודה",
            value: "ביצוע בשלבים בהתאם לתקציב",
            evidenceIds: [],
            dependsOnItemIds: ["proposed-budget"],
          },
        ],
        issues: [],
      },
      context
    )
  )
  session.state = accepted(
    applyHumanProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "decision:confirm-plan",
        baseRevision: 1,
        type: "confirm",
        itemId: "confirmed-plan",
      },
      context
    )
  )

  const result = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [
        {
          itemId: "proposed-budget",
          value: "75,000 ₪",
          quote: "במקום 50,000 ₪ ייקבע תקציב של 75,000 ₪",
        },
      ],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:dependent-change"
  )
  assert.equal(result.accepted, true)
  assert.equal(
    session.state.items.find(({ id }) => id === "proposed-budget").status,
    "proposed"
  )
  assert.equal(
    session.state.items.find(({ id }) => id === "confirmed-plan").status,
    "confirmed"
  )
  assert.equal(result.focusIssueId, session.state.issues[0].id)
})

test("unsupported or ambiguous quotes reject the complete turn", () => {
  const session = newSession()
  const before = structuredClone(session.state)
  const result = applyDiscoveryTurn(
    session,
    {
      facts: [
        {
          label: "תקציב",
          value: "100,000 ₪",
          quote: "המרווח",
          kind: "stated",
        },
      ],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:unsupported"
  )
  assert.equal(result.accepted, false)
  assert.deepEqual(session.state, before)
})

test("exact unknown and UI action replies are filtered without losing the next question", () => {
  const session = newSession()
  const result = applyDiscoveryTurn(
    session,
    {
      facts: [
        {
          label: "החלטה",
          value: "עוד לא החלטתי",
          quote: "עוד לא החלטתי",
          kind: "stated",
        },
        {
          label: "פעולה",
          value: "לדחות להמשך",
          quote: "לדחות להמשך",
          kind: "stated",
        },
      ],
      changes: [
        {
          itemId: "stale-budget-id",
          value: "לא ידוע כרגע",
          quote: "לא ידוע כרגע",
        },
      ],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: {
        question: "מה התקציב המרבי?",
        choices: [],
      },
    },
    "discovery-turn:unknown-1"
  )
  assert.equal(result.accepted, true)
  assert.equal(session.state.items.length, 0)
  assert.ok(result.focusIssueId)
  assert.equal(
    session.state.issues.find(({ id }) => id === result.focusIssueId)?.status,
    "open"
  )
})

test("a stopped topic can return through fresh evidence or an explicit human reopen", () => {
  const session = newSession()
  const question = {
    topic: "occupancy",
    topicLabel: "מגורים במהלך העבודה",
    question: "האם הדיירים יישארו בדירה בזמן העבודות?",
    choices: [],
  }
  const turn = {
    facts: [],
    changes: [],
    ambiguities: [],
    unresolvedDecisions: [],
    nextQuestion: question,
  }
  const first = applyDiscoveryTurn(session, turn, "coverage-occupancy")
  assert.ok(first.focusIssueId)
  const resolve = (id, status) => {
    session.state = accepted(
      applyHumanProjectOperation(
        session.state,
        {
          version: 1,
          projectId,
          id: `decision:${status}`,
          baseRevision: session.state.revision,
          type: "set-issue-status",
          issueId: id,
          status,
        },
        { projectId, sources: session.sources }
      )
    )
  }
  resolve(first.focusIssueId, "deferred")
  const repeat = {
    ...turn,
    nextQuestion: {
      ...question,
      issueId: first.focusIssueId,
      question: "היכן יגורו הדיירים בזמן השיפוץ?",
    },
  }
  assert.equal(
    applyDiscoveryTurn(session, repeat, "coverage-repeat").focusIssueId,
    null
  )

  const latest = "הדירה החלופית כבר לא זמינה"
  session.sources.push({
    type: "user-text",
    messageId: "discovery-fresh",
    partIndex: 0,
    text: latest,
  })
  const changed = applyDiscoveryTurn(
    session,
    {
      ...repeat,
      nextQuestion: { ...repeat.nextQuestion, revisitQuote: latest },
    },
    "coverage-fresh"
  )
  assert.ok(changed.focusIssueId)
  assert.notEqual(changed.focusIssueId, first.focusIssueId)
  assert.equal(
    session.state.issues.find(({ id }) => id === first.focusIssueId).status,
    "deferred"
  )
  resolve(changed.focusIssueId, "unknown")
  resolve(changed.focusIssueId, "open")
  const reopened = applyDiscoveryTurn(
    session,
    {
      ...repeat,
      nextQuestion: { ...repeat.nextQuestion, issueId: changed.focusIssueId },
    },
    "coverage-reopened"
  )
  assert.equal(reopened.focusIssueId, changed.focusIssueId)
})
