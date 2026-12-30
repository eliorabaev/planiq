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
  assert.ok(brief.sections.some(({ entries }) => entries.some(({ label, authority }) => label === "תקציב מרבי" && authority === "proposed")))
  assert.deepEqual(brief.proposals.map(({ text }) => text), ["תנאי מגורים: הדיירים ימשיכו להתגורר בבית"])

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

test("explicit open issueId takes precedence over shared generic topics and prevents lockout", () => {
  const session = newSession()
  const seed = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [
        "האם צריך חיבור ליומן חיצוני?",
        "מי מאשר שינוי בתורים?",
        "מה מדיניות ביטול תורים?",
      ],
      nextQuestion: {
        topic: "appointment_scheduling",
        topicLabel: "כללי קביעת תורים",
        question: "איך קובעים תורים?",
        choices: [],
      },
    },
    "discovery-turn:generic-seed"
  )
  assert.equal(seed.accepted, true)
  const decisions = session.state.issues.filter(
    ({ topic }) => topic === "discovery_decision"
  )
  assert.equal(decisions.length, 3)

  // Targeting the first open decision with its shared topic must bind to it, not the last decision.
  const pickFirst = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: {
        issueId: decisions[0].id,
        topic: "discovery_decision",
        question: decisions[0].description,
        choices: [],
      },
    },
    "discovery-turn:pick-first"
  )
  assert.equal(pickFirst.accepted, true)
  assert.equal(pickFirst.focusIssueId, decisions[0].id)

  // Closing the last decision must not lock out remaining open decisions sharing the generic topic.
  session.state = accepted(
    applyHumanProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "decision:close-last",
        baseRevision: session.state.revision,
        type: "answer-issue",
        issueId: decisions[2].id,
        value: "עד 24 שעות מראש",
        evidence: [],
        evidenceIds: [],
      },
      { projectId, sources: session.sources }
    )
  )

  const pickSecond = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: {
        issueId: decisions[1].id,
        topic: "discovery_decision",
        question: decisions[1].description,
        choices: [],
      },
    },
    "discovery-turn:pick-second"
  )
  assert.equal(pickSecond.accepted, true)
  assert.equal(pickSecond.focusIssueId, decisions[1].id)

  const replayed = replayProjectJournal(
    { projectId, sources: session.sources },
    session.state.journal
  )
  assert.equal(replayed.ok, true)
  assert.deepEqual(replayed.state, session.state)
})

test("same-turn ambiguity or decision matching the selected question is not duplicated", () => {
  const session = newSession()
  const callId = "discovery-turn:same-turn-dedup"
  const input = {
    facts: [],
    changes: [],
    ambiguities: ["איך קובעים תורים?", "האם יש הגבלת גיל?"],
    unresolvedDecisions: ["כללי קביעת תורים"],
    nextQuestion: {
      topic: "booking_flow",
      topicLabel: "כללי קביעת תורים",
      question: "איך קובעים תורים?",
      choices: [],
    },
  }
  const result = applyDiscoveryTurn(session, input, callId)
  assert.equal(result.accepted, true)
  assert.ok(result.focusIssueId)
  assert.equal(session.state.issues.length, 2)
  assert.deepEqual(
    session.state.issues.map(({ topic, description }) => [topic, description]),
    [
      ["discovery_ambiguity", "האם יש הגבלת גיל?"],
      ["booking_flow", "כללי קביעת תורים"],
    ]
  )

  // Replay with an answer to the asked question closes only that issue and leaves the other open.
  const replayed = replayProjectSession([
    ...messages,
    {
      id: "assistant-dedup",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          toolCallId: callId,
          state: "output-available",
          input,
          output: { operationId: `tool:${callId}`, accepted: true },
        },
        {
          type: "tool-ask_user",
          toolCallId: "ask-dedup",
          state: "output-available",
          input: {
            issueId: result.focusIssueId,
            questions: [{ question: "איך קובעים תורים?", choices: [] }],
          },
          output: [{ question: "איך קובעים תורים?", answer: "דרך האתר" }],
        },
      ],
    },
  ])
  assert.equal(replayed.validTranscript, true)
  assert.deepEqual(
    replayed.state.issues
      .filter(({ status }) => status === "open")
      .map(({ description }) => description),
    ["האם יש הגבלת גיל?"]
  )
})

test("open-issue fallback prevents premature wrap-up and ignores unknown, deferred, answered, and not_applicable issues", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const seed = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      ambiguities: ["האם נדרש יומן נפרד לכל מטפל?"],
      unresolvedDecisions: ["מה מדיניות ביטול תורים?"],
      nextQuestion: null,
    },
    "discovery-turn:fallback-seed"
  )
  assert.equal(seed.accepted, true)
  assert.equal(seed.focusIssueId, session.state.issues[0].id)

  // Resolve the first issue as unknown and second as deferred; wrap-up is now allowed.
  for (const [index, status] of [
    [0, "unknown"],
    [1, "deferred"],
  ]) {
    session.state = accepted(
      applyHumanProjectOperation(
        session.state,
        {
          version: 1,
          projectId,
          id: `decision:resolve-${index}`,
          baseRevision: session.state.revision,
          type: "set-issue-status",
          issueId: session.state.issues[index].id,
          status,
        },
        context
      )
    )
  }

  const wrapUpTurn = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
    },
    "discovery-turn:fallback-wrapup"
  )
  assert.equal(wrapUpTurn.accepted, true)
  assert.equal(wrapUpTurn.focusIssueId, null)
})

test("unified decisions support same-turn decisionRef and multiple independent decisions sharing a topic", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const first = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      decisions: [
        {
          ref: "d1",
          topic: "notifications",
          label: "ערוץ שליחת התזכורות",
          kind: "gap",
        },
        {
          ref: "d2",
          topic: "notifications",
          label: "זמן שליחת התזכורת לפני התור",
          kind: "gap",
        },
      ],
      resolvedIssues: [],
      nextQuestion: {
        decisionRef: "d1",
        topic: "notifications",
        question: "באיזה ערוץ יישלחו תזכורות למטופלים?",
        choices: [],
      },
    },
    "discovery-turn:shared-topic-1"
  )
  assert.equal(first.accepted, true)
  assert.equal(session.state.issues.length, 2)
  assert.equal(first.focusIssueId, session.state.issues[0].id)
  assert.equal(
    session.state.issues[0].question,
    "באיזה ערוץ יישלחו תזכורות למטופלים?"
  )

  // Answer d1; d2 shares topic "notifications" and must remain open and askable by issueId.
  const [d1, d2] = session.state.issues
  session.state = accepted(
    applyHumanProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "decision:answer-d1",
        baseRevision: session.state.revision,
        type: "answer-issue",
        issueId: d1.id,
        value: "וואטסאפ בלבד",
        evidence: [],
        evidenceIds: [],
      },
      context
    )
  )

  const second = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      decisions: [],
      resolvedIssues: [],
      nextQuestion: {
        issueId: d2.id,
        topic: "notifications",
        question: "כמה זמן לפני התור תישלח התזכורת?",
        choices: [],
      },
    },
    "discovery-turn:shared-topic-2"
  )
  assert.equal(second.accepted, true)
  assert.equal(second.focusIssueId, d2.id)
  assert.equal(session.state.issues.length, 2)
})

test("multi-issue resolution closes only evidence-backed open issues and leaves partial, unsupported, or non-open issues intact", () => {
  const session = newSession()
  const context = { projectId, sources: session.sources }
  const seed = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      decisions: [
        {
          ref: "d1",
          topic: "budget",
          label: "מסגרת התקציב",
          kind: "gap",
        },
        {
          ref: "d2",
          topic: "occupancy",
          label: "מגורים בזמן השיפוץ",
          kind: "gap",
        },
        {
          ref: "d3",
          topic: "schedule",
          label: "מועד המסירה",
          kind: "gap",
        },
        {
          ref: "d4",
          topic: "permits",
          label: "אישורי בנייה",
          kind: "gap",
        },
      ],
      resolvedIssues: [],
      nextQuestion: {
        decisionRef: "d1",
        topic: "budget",
        question: "מה התקציב המרבי?",
        choices: [],
      },
    },
    "discovery-turn:multi-seed"
  )
  assert.equal(seed.accepted, true)
  const [, occupancy, schedule, permits] = session.state.issues

  // Mark permits as deferred by human decision so model cannot overwrite it.
  session.state = accepted(
    applyHumanProjectOperation(
      session.state,
      {
        version: 1,
        projectId,
        id: "decision:defer-permits",
        baseRevision: session.state.revision,
        type: "set-issue-status",
        issueId: permits.id,
        status: "deferred",
      },
      context
    )
  )

  const resolveTurn = applyDiscoveryTurn(
    session,
    {
      facts: [
        {
          label: "מגורים",
          value: "נישאר בדירה בזמן השיפוץ",
          quote: "נישאר בדירה בזמן השיפוץ",
          kind: "stated",
        },
      ],
      changes: [],
      decisions: [],
      resolvedIssues: [
        { issueId: occupancy.id, quote: "נישאר בדירה בזמן השיפוץ" },
        { issueId: schedule.id, quote: "ציטוט שלא קיים בתשובה" },
        { issueId: permits.id, quote: "נישאר בדירה בזמן השיפוץ" },
      ],
      nextQuestion: null,
    },
    "discovery-turn:multi-resolve"
  )
  assert.equal(resolveTurn.accepted, true)
  assert.equal(
    session.state.issues.find(({ id }) => id === occupancy.id).status,
    "answered"
  )
  assert.equal(
    session.state.issues.find(({ id }) => id === occupancy.id)
      .decisionOperationId,
    undefined
  )
  assert.equal(
    session.state.issues.find(({ id }) => id === schedule.id).status,
    "open"
  )
  assert.equal(
    session.state.issues.find(({ id }) => id === permits.id).status,
    "deferred"
  )
  assert.equal(
    session.state.items.every(({ status }) => status === "proposed"),
    true
  )
  // Fallback selects an open issue (not the resolved occupancy or deferred permits).
  assert.ok(
    resolveTurn.focusIssueId !== occupancy.id &&
      resolveTurn.focusIssueId !== permits.id
  )

  // Unknown/undecided answer cannot resolve an open issue even if quoted verbatim.
  session.sources.push({
    type: "user-text",
    messageId: "undecided-reply",
    partIndex: 0,
    text: "עוד לא החלטתי",
  })
  const undecided = applyDiscoveryTurn(
    session,
    {
      facts: [],
      changes: [],
      decisions: [],
      resolvedIssues: [{ issueId: schedule.id, quote: "עוד לא החלטתי" }],
      nextQuestion: null,
    },
    "discovery-turn:multi-undecided"
  )
  assert.equal(undecided.accepted, true)
  assert.equal(
    session.state.issues.find(({ id }) => id === schedule.id).status,
    "open"
  )

  const replayed = replayProjectJournal(
    { projectId, sources: session.sources },
    session.state.journal
  )
  assert.equal(replayed.ok, true)
  assert.deepEqual(replayed.state, session.state)
})

test("historical transcript with legacy ambiguities and unresolvedDecisions replays cleanly", () => {
  const opening = "אנחנו מרפאה קטנה וצריכים מערכת לקביעת תורים."
  const callId = "discovery-turn:historical-s1"
  const legacyTurn = {
    facts: [
      {
        label: "סוג עסק",
        value: "מרפאה קטנה",
        quote: opening,
        kind: "stated",
      },
    ],
    changes: [],
    ambiguities: [],
    unresolvedDecisions: ["יש להגדיר מה כלול בתוצאה הראשונה של הפרויקט"],
    nextQuestion: {
      topic: "scope",
      topicLabel: "היקף הפרויקט",
      question: "מה כלול בתוצאה הראשונה של הפרויקט?",
      choices: [],
    },
  }
  const probe = replayProjectSession([
    { id: "s1-intake", role: "user", parts: [{ type: "text", text: opening }] },
    {
      id: "assistant-hist",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          toolCallId: callId,
          state: "output-available",
          input: legacyTurn,
          output: { operationId: `tool:${callId}`, accepted: true },
        },
      ],
    },
  ])
  assert.equal(probe.validTranscript, true)
  assert.equal(probe.state.items.length, 1)
  assert.equal(probe.state.issues.length, 2)
})
