import assert from "node:assert/strict"
import { test } from "node:test"

import {
  detectDiscoveryProfile,
  discoveryTopics,
  draftDiscoveryConflict,
  draftDiscoveryGaps,
  eligibleCuratedGaps,
  rankDiscoveryIssues,
  selectDiscoveryQuestion,
} from "../lib/domain-profiles.ts"
import {
  applyAssistantProjectOperation,
  applyHumanProjectOperation,
  createProjectState,
  replayProjectJournal,
  replayProjectSession,
} from "../lib/project-state.ts"
import { appTranscript } from "./fixtures/transcripts.ts"

const context = { projectId: "discovery", sources: [] }
const envelope = (state, id) => ({
  version: 1,
  projectId: state.projectId,
  baseRevision: state.revision,
  id,
})
function accept(result) {
  assert.equal(result.ok, true, result.error)
  return result.state
}
function propose(state, proposal, evidenceContext = context) {
  return accept(
    applyAssistantProjectOperation(
      state,
      {
        ...envelope(state, `proposal:${state.revision}`),
        type: "propose",
        items: [],
        issues: [],
        evidence: [],
        ...proposal,
      },
      evidenceContext
    )
  )
}
function decide(state, operation, evidenceContext = context) {
  return accept(
    applyHumanProjectOperation(
      state,
      {
        ...envelope(state, `decision:${state.revision}`),
        ...operation,
      },
      evidenceContext
    )
  )
}

test("Hebrew briefs produce distinct scope questions and stable fallback profiles", () => {
  const cases = [
    ["אנחנו מתכננים שיפוץ של הדירה", "renovation", "renovation_scope"],
    ["אנחנו בונים אפליקציה למסחר", "software", "software_scope"],
    ["צריך לקצר את תהליך קליטת עובדי הארגון", "organization", "process_scope"],
    ["מתכננים כנס לעובדים", "event", "event_scope"],
    ["יש לי רעיון חדש", "generic", "scope"],
    ["אפליקציה לניהול כנס", "mixed", "scope"],
  ]
  for (const [brief, profile, topic] of cases) {
    assert.equal(detectDiscoveryProfile(brief), profile)
    const initial = createProjectState(context.projectId)
    const issues = draftDiscoveryGaps(initial, profile)
    const state = propose(initial, { issues: issues.toReversed() })
    assert.equal(selectDiscoveryQuestion(state, profile).topic, topic)
    assert.deepEqual(
      rankDiscoveryIssues(state, profile).map((issue) => issue.topic),
      discoveryTopics(profile).map((entry) => entry.topic)
    )
    assert.deepEqual(draftDiscoveryGaps(state, profile), [])
    if (profile === "software") {
      assert.deepEqual(
        rankDiscoveryIssues(state, "mixed").map((issue) => issue.topic),
        ["acceptance", "budget", "schedule"]
      )
    }
  }
})

test("issue decisions replay and suppress answered, deferred, unknown and N/A topics", () => {
  const initial = createProjectState(context.projectId)
  const issues = draftDiscoveryGaps(initial, "renovation")
  const [scope, acceptance, constraints, budget, schedule] = issues
  let state = propose(initial, { issues })
  const set = (issue, status) => {
    state = decide(state, {
      type: "set-issue-status",
      issueId: issue.id,
      status,
    })
  }
  const answer = {
    type: "answer-issue",
    issueId: scope.id,
    value: "המטבח בלבד",
    evidence: [],
    evidenceIds: [],
  }
  assert.equal(
    applyAssistantProjectOperation(
      state,
      {
        ...envelope(state, "untrusted"),
        ...answer,
      },
      context
    ).ok,
    false
  )
  state = decide(state, answer)
  set(acceptance, "deferred")
  set(constraints, "unknown")
  set(budget, "not_applicable")
  state = propose(state, { issues: [{ ...scope, id: "duplicate-scope" }] })
  assert.equal(
    selectDiscoveryQuestion(state, "renovation").issueId,
    schedule.id
  )
  assert.equal(
    state.issues.find(({ id }) => id === acceptance.id).status,
    "deferred"
  )
  for (const issue of [scope, acceptance, constraints, budget]) {
    set(issue, "open")
    assert.equal(selectDiscoveryQuestion(state, "renovation").issueId, issue.id)
    set(issue, "deferred")
  }
  const replay = replayProjectJournal(context, state.journal)
  assert.deepEqual(accept(replay), state)
})

test("a legacy unknown stays suppressed until a human explicitly reopens it", () => {
  const { state, sources } = replayProjectSession(appTranscript)
  const budget = state.issues.find(({ topic }) => topic === "budget")
  assert.equal(selectDiscoveryQuestion(state, "software"), undefined)
  const reopened = decide(
    state,
    { type: "set-issue-status", issueId: budget.id, status: "open" },
    { projectId: state.projectId, sources }
  )
  assert.equal(selectDiscoveryQuestion(reopened, "software").issueId, budget.id)
})

test("a material conflict ranks first, links both claims, and preserves a human correction", () => {
  const claims = ["50,000 ₪", "75,000 ₪"]
  const evidenceContext = {
    ...context,
    sources: claims.map((text, index) => ({
      type: "user-text",
      messageId: `claim:${index}`,
      partIndex: 0,
      text,
    })),
  }
  const evidence = evidenceContext.sources.map(
    ({ text, ...source }, index) => ({
      ...source,
      id: `source:${index}`,
      quote: text,
      start: 0,
      end: text.length,
    })
  )
  const itemIds = ["estimate", "limit"]
  const items = itemIds.map((id, index) => ({
    id,
    label: "תקציב",
    value: claims[index],
    evidenceIds: [evidence[index].id],
    dependsOnItemIds: [],
  }))
  const initial = createProjectState(context.projectId)
  const issues = draftDiscoveryGaps(initial, "mixed")
  const budget = issues.find(({ topic }) => topic === "budget")
  let state = propose(initial, { issues, items, evidence }, evidenceContext)
  state = decide(
    state,
    {
      type: "answer-issue",
      issueId: budget.id,
      value: claims[0],
      evidence: [],
      evidenceIds: [evidence[0].id],
    },
    evidenceContext
  )
  const input = {
    id: "budget-conflict",
    topic: "budget",
    question: "מה התקציב שאושר?",
    itemIds,
  }
  const conflict = draftDiscoveryConflict(state, input)
  assert.deepEqual(
    conflict.evidenceIds,
    evidence.map(({ id }) => id)
  )
  state = propose(state, { issues: [conflict] }, evidenceContext)
  assert.equal(selectDiscoveryQuestion(state, "mixed").issueId, conflict.id)
  assert.equal(
    draftDiscoveryConflict(state, { ...input, id: "another-conflict" }),
    undefined
  )
  state = decide(
    state,
    { type: "set-issue-status", issueId: conflict.id, status: "deferred" },
    evidenceContext
  )
  assert.equal(selectDiscoveryQuestion(state, "mixed").topic, "scope")
  state = decide(
    state,
    {
      type: "correct",
      itemId: itemIds[0],
      value: claims[1],
      evidence: [],
      evidenceIds: [evidence[1].id],
    },
    evidenceContext
  )
  assert.equal(state.items[0].value, claims[1])
  assert.equal(state.items[0].status, "confirmed")
  assert.equal(state.issues.at(-1).status, "invalidated")
  assert.equal(draftDiscoveryConflict(state, input), undefined)
  assert.equal(
    rankDiscoveryIssues(state, "mixed").some(({ topic }) => topic === "budget"),
    false
  )
  assert.deepEqual(
    accept(replayProjectJournal(evidenceContext, state.journal)),
    state
  )
})

test("eligibleCuratedGaps treats confirmed/corrected items without evidence as addressed and re-surfaces invalidated topics", () => {
  const initial = createProjectState(context.projectId)

  // Proposed curated item WITHOUT evidence does NOT address its curated topic.
  let state = propose(initial, {
    items: [
      {
        id: "budget",
        label: "תקציב",
        value: "לא מאומת",
        evidenceIds: [],
        dependsOnItemIds: [],
      },
    ],
  })
  assert.ok(
    eligibleCuratedGaps(state, "software").some(({ topic }) => topic === "budget")
  )

  // Human confirmation (even with empty evidenceIds) marks the curated topic addressed.
  let confirmedState = decide(state, { type: "confirm", itemId: "budget" })
  assert.equal(
    eligibleCuratedGaps(confirmedState, "software").some(
      ({ topic }) => topic === "budget"
    ),
    false
  )

  // Human correction with empty evidenceIds also marks the curated topic addressed.
  let correctedState = decide(state, {
    type: "correct",
    itemId: "budget",
    value: "45,000 ₪",
    evidence: [],
    evidenceIds: [],
  })
  assert.equal(
    eligibleCuratedGaps(correctedState, "software").some(
      ({ topic }) => topic === "budget"
    ),
    false
  )

  // Proposed curated item WITH verified evidence counts as addressed.
  const evidenceContext = {
    ...context,
    sources: [
      {
        type: "user-text",
        messageId: "brief",
        partIndex: 0,
        text: "התקציב הוא 60,000 ₪",
      },
    ],
  }
  const evidenced = propose(
    initial,
    {
      evidence: [
        {
          id: "ev-budget",
          type: "user-text",
          messageId: "brief",
          partIndex: 0,
          quote: "60,000 ₪",
          start: 11,
          end: 19,
        },
      ],
      items: [
        {
          id: "budget",
          label: "תקציב",
          value: "60,000 ₪",
          evidenceIds: ["ev-budget"],
          dependsOnItemIds: [],
        },
      ],
    },
    evidenceContext
  )
  assert.equal(
    eligibleCuratedGaps(evidenced, "software").some(
      ({ topic }) => topic === "budget"
    ),
    false
  )

  // An invalidated issue (e.g. a gap depending on a corrected assumption) must not
  // permanently suppress its curated topic, and receives a non-colliding gap ID.
  let dependentState = propose(
    initial,
    {
      items: [
        {
          id: "hosting",
          label: "אירוח",
          value: "שרת מקומי",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
      ],
      issues: [
        {
          id: "discovery:schedule",
          topic: "schedule",
          kind: "gap",
          description: "מה מועד ההתקנה בשרת המקומי?",
          evidenceIds: [],
          dependsOnItemIds: ["hosting"],
        },
      ],
    },
    context
  )
  assert.equal(
    eligibleCuratedGaps(dependentState, "generic").some(
      ({ topic }) => topic === "schedule"
    ),
    false
  )
  dependentState = decide(dependentState, {
    type: "correct",
    itemId: "hosting",
    value: "ענן מנוהל",
    evidence: [],
    evidenceIds: [],
  })
  assert.equal(dependentState.issues[0].status, "invalidated")
  const resurfaced = eligibleCuratedGaps(dependentState, "generic").find(
    ({ topic }) => topic === "schedule"
  )
  assert.ok(resurfaced)
  assert.equal(resurfaced.id, "discovery:schedule:1")

  // Known, unfamiliar (generic), and mixed profiles expose their expected curated topics.
  assert.deepEqual(
    eligibleCuratedGaps(initial, "renovation").map(({ topic }) => topic),
    ["renovation_scope", "acceptance", "site_constraints", "budget", "schedule"]
  )
  assert.deepEqual(
    eligibleCuratedGaps(initial, "generic").map(({ topic }) => topic),
    ["scope", "acceptance", "budget", "schedule"]
  )
  assert.deepEqual(
    eligibleCuratedGaps(initial, "mixed").map(({ topic }) => topic),
    ["scope", "acceptance", "budget", "schedule"]
  )
})
