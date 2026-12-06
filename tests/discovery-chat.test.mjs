import assert from "node:assert/strict"
import { test } from "node:test"
import { convertToModelMessages, validateUIMessages } from "ai"

import {
  boundDiscoveryHistory,
  LOCAL_DISCOVERY_CALL_PREFIX,
  outstandingIssues,
} from "../lib/discovery-context.ts"
import { rankDiscoveryIssues } from "../lib/domain-profiles.ts"
import {
  applyChatProposal,
  applyChatProposalWithDiagnostics,
  chatProposalResultSchema,
  chatProposalSchema,
  replayProjectSession,
} from "../lib/project-state.ts"
import {
  askUser,
  buildFallbackQuestion,
  issueActions,
  selectFocusedAsk,
} from "../tools/ask_user.ts"

const question = "מה מסגרת התקציב לפרויקט?"
const issue = {
  id: "discovery:budget",
  topic: "budget",
  description: question,
  kind: "gap",
  evidenceIds: [],
  dependsOnItemIds: [],
}
const focused = { issueId: issue.id, questions: [{ question, choices: [] }] }
const user = {
  role: "user",
  id: "intake",
  parts: [{ type: "text", text: "מתכננים שיפוץ" }],
}
const assistant = (id, ...parts) => ({ id, role: "assistant", parts })
const answered = (id, input, answer, action) => ({
  type: "tool-ask_user",
  state: "output-available",
  toolCallId: id,
  input,
  output: [
    {
      question: input.questions[0].question,
      answer,
      ...(action && { action }),
    },
  ],
})

test("question boundary rejects batches, duplicates, malformed choices and other issues", () => {
  const other = { ...focused, issueId: "other" }
  const withQuestion = (question, choices = []) => ({
    ...focused,
    questions: [{ question, choices }],
  })
  for (const candidates of [
    [],
    [focused, focused],
    [other],
    [{ ...focused, questions: [...focused.questions, ...focused.questions] }],
    [withQuestion("מה התקציב? ומתי?")],
    [withQuestion("הגדרת תקציב ללא סימן שאלה.")],
    [withQuestion(question, ["א", "א", "ב"])],
    [withQuestion(question, ["א", "ב"])],
  ]) {
    assert.equal(selectFocusedAsk(candidates, issue.id), undefined)
  }
  assert.deepEqual(selectFocusedAsk([focused], issue.id), focused)

  // Decoupled natural question wording for the same issue (including declarative descriptions) is accepted.
  const rephrased = withQuestion("מה התקציב המשוער שהוקצה לגרסה הראשונה?")
  assert.deepEqual(selectFocusedAsk([rephrased], issue.id), rephrased)

  const declarativeIssueId = "barbershop_availability"
  const contextualAsk = {
    issueId: declarativeIssueId,
    questions: [
      {
        question: "איך תרצו לנהל את השעות הפנויות לקביעת תורים?",
        choices: [],
      },
    ],
  }
  assert.deepEqual(
    selectFocusedAsk([contextualAsk], declarativeIssueId),
    contextualAsk
  )
  assert.equal(selectFocusedAsk([contextualAsk], "unrelated_issue"), undefined)
})

test("contextual fallback preserves dynamic and declarative issue descriptions across domains", () => {
  // Already a valid question -> returned as-is.
  assert.equal(
    buildFallbackQuestion({
      kind: "gap",
      description: "כמה פרקים מתוכננים בעונה הראשונה?",
    }),
    "כמה פרקים מתוכננים בעונה הראשונה?"
  )

  // Declarative dynamic gap -> contextual question preserving the actual topic.
  const gapFallback = buildFallbackQuestion({
    kind: "gap",
    description:
      "הגדרת אופן ניהול הזמינות והשעות הפנויות לקביעת תורים במספרה.",
  })
  assert.equal(
    gapFallback,
    "מה צריך לקבוע לגבי הגדרת אופן ניהול הזמינות והשעות הפנויות לקביעת תורים במספרה?"
  )
  assert.notEqual(gapFallback, "מה צריך לקבוע בנושא הפתוח?")

  // Unfamiliar domain (podcast studio) declarative gap & conflict fallbacks.
  assert.equal(
    buildFallbackQuestion({
      kind: "gap",
      description: "אקוסטיקה וציוד הקלטה נדרשים לאולפן הפודקאסט הקהילתי.",
    }),
    "מה צריך לקבוע לגבי אקוסטיקה וציוד הקלטה נדרשים לאולפן הפודקאסט הקהילתי?"
  )
  assert.equal(
    buildFallbackQuestion({
      kind: "conflict",
      description: "תדירות פרסום הפרקים בין שבועי לדו-שבועי.",
    }),
    "איך ליישב את הסתירה לגבי תדירות פרסום הפרקים בין שבועי לדו-שבועי?"
  )

  // Multi-question description extracts the first valid question cleanly.
  assert.equal(
    buildFallbackQuestion({
      kind: "gap",
      description: "איזה ציוד הקלטה כבר קיים? והאם נדרש טכנאי קול?",
    }),
    "איזה ציוד הקלטה כבר קיים?"
  )

  // Oversized declarative description truncates safely within the 220-char schema limit.
  const longFallback = buildFallbackQuestion({
    kind: "gap",
    description: "הגדרת דרישות " + "פירוט ".repeat(60),
  })
  assert.ok(longFallback.length <= 220)
  assert.ok(longFallback.endsWith("?"))
})

test("linked replies replay evidence and outstanding status, including reopen and retry", async () => {
  const proposal = { baseRevision: 0, evidence: [], items: [], issues: [issue] }
  const toolCallId = LOCAL_DISCOVERY_CALL_PREFIX + "proposal"
  const update = {
    type: "tool-update_project_state",
    state: "output-available",
    toolCallId,
    input: proposal,
    output: applyChatProposal(
      replayProjectSession([user]),
      proposal,
      toolCallId
    ),
  }
  for (const [value, action, expected, count] of [
    ["40,000 ₪ כולל מע״מ", undefined, "answered", 0],
    ["לא ידוע כרגע", undefined, "unknown", 1],
    ["לא רלוונטי", "not_applicable", "not_applicable", 0],
    ["לדחות להמשך", "deferred", "deferred", 1],
  ]) {
    const answerId = LOCAL_DISCOVERY_CALL_PREFIX + expected
    const reply = answered(answerId, focused, value, action)
    await validateUIMessages({
      messages: [assistant("answer", reply)],
      tools: { ask_user: askUser },
    })
    const prefix = [
      user,
      assistant("turn", update, { type: "step-start" }, reply),
    ]
    const session = replayProjectSession(prefix)
    assert.equal(session.state.issues[0].status, expected)
    assert.equal(outstandingIssues(session).length, count)
    assert.equal(session.state.evidence[0].quote, value)
    assert.equal(rankDiscoveryIssues(session.state, "renovation").length, 0)

    const decision = {
      afterOperationId: `tool:${answerId}`,
      operation: {
        version: 1,
        projectId: user.id,
        baseRevision: session.state.revision,
        id: "decision:manual-reopen",
        type: "set-issue-status",
        issueId: issue.id,
        status: "open",
      },
    }
    const retry = replayProjectSession(prefix, [decision])
    assert.equal(retry.validDecisions, true)
    assert.equal(rankDiscoveryIssues(retry.state, "renovation")[0].id, issue.id)
    assert.deepEqual(retry.state.evidence, session.state.evidence)
    const history = await convertToModelMessages(
      boundDiscoveryHistory(prefix, retry)
    )
    assert.deepEqual(
      history.map(({ role }) => role),
      ["user", "assistant", "user"]
    )
    assert.deepEqual(history.at(-1).content, [{ type: "text", text: value }])
  }
})

test("a newer signed legacy multi-question group survives oversized text and older history", async () => {
  const legacy = {
    questions: [
      { question: "מה התקציב?", choices: ["א", "ב", "ג"] },
      { question: "מהו מועד היעד?", choices: ["ד", "ה", "ו"] },
    ],
  }
  const older = answered("old-tool", { questions: [legacy.questions[0]] }, "א")
  const latest = {
    ...answered("gemini-tool", legacy, "ב"),
    output: [
      { question: "מה התקציב?", answer: "ב" },
      { question: "מהו מועד היעד?", answer: "ו" },
    ],
    callProviderMetadata: { google: { thoughtSignature: "current-signature" } },
  }
  const turns = [
    user,
    assistant("old", { type: "text", text: "x".repeat(40_000) }, older),
    assistant("continued", { type: "text", text: "y".repeat(40_000) }, latest),
  ]
  const validated = await validateUIMessages({
    messages: turns,
    tools: { ask_user: askUser },
  })
  const session = replayProjectSession(validated)
  assert.deepEqual(
    session.sources.map(({ text }) => text),
    [user.parts[0].text, "א", "ב", "ו"]
  )
  const history = await convertToModelMessages(
    boundDiscoveryHistory(validated, session),
    { ignoreIncompleteToolCalls: true }
  )
  assert.deepEqual(
    history.map(({ role }) => role),
    ["user", "assistant", "tool"]
  )
  assert.equal(history[1].content[0].toolCallId, "gemini-tool")
  assert.deepEqual(
    history[1].content[0].providerOptions,
    latest.callProviderMetadata
  )
  assert.equal(history[2].content[0].toolCallId, "gemini-tool")
  assert.deepEqual(history[2].content[0].output.value, latest.output)
})

test("a live model conflict inherits both verified claim citations on replay", () => {
  const source = {
    ...user,
    parts: [
      { type: "text", text: "המסירה ביוני" },
      { type: "text", text: "המסירה ביולי" },
    ],
  }
  const session = replayProjectSession([source])
  const input = {
    baseRevision: 0,
    evidence: session.sources.map(({ text }, sourceIndex) => ({
      id: `cite-${sourceIndex}`,
      quote: text,
      sourceIndex,
    })),
    items: session.sources.map(({ text }, index) => ({
      id: `claim-${index}`,
      label: "מועד מסירה",
      value: text,
      evidenceIds: [`cite-${index}`],
      dependsOnItemIds: [],
    })),
    issues: [
      {
        ...issue,
        id: "delivery-conflict",
        topic: "schedule",
        kind: "conflict",
        description: "איזה מועד מסירה חל על הפרויקט?",
        dependsOnItemIds: ["claim-0", "claim-1"],
      },
    ],
  }
  const output = applyChatProposal(session, input, "conflict")
  assert.equal(output.accepted, true)
  const replayed = replayProjectSession([
    source,
    assistant("conflict-turn", {
      type: "tool-update_project_state",
      state: "output-available",
      toolCallId: "conflict",
      input,
      output,
    }),
  ])
  assert.deepEqual(replayed.state, session.state)
  assert.deepEqual(
    rankDiscoveryIssues(replayed.state, "renovation")[0].evidenceIds,
    ["cite-0", "cite-1"]
  )
})

test("focused question boundary accepts 3 distinct contextual choices or free text and rejects invalid choice shapes", () => {
  const validChoices = {
    issueId: "discovery:software_scope",
    questions: [
      {
        question: "איזו יכולת תהיה בלב הגרסה הראשונה?",
        choices: ["הזמנת תורים", "ניהול לקוחות", "גביית תשלומים"],
      },
    ],
  }
  assert.deepEqual(
    selectFocusedAsk([validChoices], "discovery:software_scope"),
    validChoices
  )

  const validFreeText = {
    issueId: "discovery:budget",
    questions: [{ question: "מה מסגרת התקציב הזמינה?", choices: [] }],
  }
  assert.deepEqual(
    selectFocusedAsk([validFreeText], "discovery:budget"),
    validFreeText
  )

  const invalidChoiceSets = [
    ["אפשרות אחת"],
    ["אפשרות א", "אפשרות ב"],
    ["א", "ב", "ג", "ד"],
    ["Web", "web", "Mobile"],
    ["אפשרות?", "ב", "ג"],
    ["אפשרות？", "ב", "ג"],
    ["אפשרות\nנוספת", "ב", "ג"],
    ["", "ב", "ג"],
    ["א".repeat(81), "ב", "ג"],
    [issueActions.unknown, "ב", "ג"],
    [issueActions.not_applicable, "ב", "ג"],
    [issueActions.deferred, "ב", "ג"],
  ]
  for (const choices of invalidChoiceSets) {
    assert.equal(
      selectFocusedAsk(
        [
          {
            issueId: "discovery:software_scope",
            questions: [
              {
                question: "איזו יכולת תהיה בלב הגרסה הראשונה?",
                choices,
              },
            ],
          },
        ],
        "discovery:software_scope"
      ),
      undefined
    )
  }
})

test("server-drafted curated gaps replay deterministically and strip local tools in boundDiscoveryHistory", async () => {
  const curatedGap = {
    id: "discovery:scope",
    topic: "scope",
    kind: "gap",
    description: "מה כלול בתוצאה הראשונה של הפרויקט?",
    evidenceIds: [],
    dependsOnItemIds: [],
  }
  const intake = {
    id: "podcast-intake",
    role: "user",
    parts: [{ type: "text", text: "רוצים להקים אולפן פודקאסט קהילתי." }],
  }
  const initialSession = replayProjectSession([intake])
  const gapCallId = LOCAL_DISCOVERY_CALL_PREFIX + "curated-gap"
  const gapInput = {
    baseRevision: 0,
    evidence: [],
    items: [],
    issues: [curatedGap],
  }
  const gapOutput = applyChatProposal(initialSession, gapInput, gapCallId)
  assert.equal(gapOutput.accepted, true)

  const askCallId = LOCAL_DISCOVERY_CALL_PREFIX + "curated-ask"
  const askInput = {
    issueId: curatedGap.id,
    questions: [
      {
        question: "מה התוצר המרכזי שצריך להשיק בשלב הראשון של האולפן?",
        choices: [],
      },
    ],
  }
  const answerText = "חדר הקלטה אחד לשני משתתפים ופרסום פרק פיילוט"
  const messages = [
    intake,
    assistant(
      "turn-1",
      {
        type: "tool-update_project_state",
        state: "output-available",
        toolCallId: gapCallId,
        input: gapInput,
        output: gapOutput,
      },
      { type: "step-start" },
      answered(askCallId, askInput, answerText)
    ),
  ]

  const validated = await validateUIMessages({
    messages,
    tools: {
      ask_user: askUser,
      update_project_state: {
        inputSchema: chatProposalSchema,
        outputSchema: chatProposalResultSchema,
      },
    },
  })
  const replayed = replayProjectSession(validated)
  assert.equal(replayed.validTranscript, true)
  assert.equal(replayed.state.issues.length, 1)
  assert.equal(replayed.state.issues[0].id, curatedGap.id)
  assert.equal(replayed.state.issues[0].status, "answered")
  assert.equal(replayed.state.issues[0].answer?.value, answerText)

  const bounded = boundDiscoveryHistory(validated, replayed)
  const serialized = JSON.stringify(bounded)
  assert.equal(serialized.includes("update_project_state"), false)
  assert.equal(serialized.includes(LOCAL_DISCOVERY_CALL_PREFIX), false)

  const modelMessages = await convertToModelMessages(bounded, {
    ignoreIncompleteToolCalls: true,
  })
  assert.deepEqual(
    modelMessages.map(({ role }) => role),
    ["user", "assistant", "user"]
  )
  assert.deepEqual(modelMessages[1].content, [
    { type: "text", text: askInput.questions[0].question },
  ])
  assert.deepEqual(modelMessages[2].content, [{ type: "text", text: answerText }])
})

test("applyChatProposalWithDiagnostics classifies duplicate ID collisions accurately", () => {
  const brief = "פיתוח אפליקציה לניהול תורים והתראות SMS ללקוחות"
  const intake = {
    id: "dup-intake",
    role: "user",
    parts: [{ type: "text", text: brief }],
  }
  const session = replayProjectSession([intake])

  // Seed initial state with one evidence, one item, and one issue.
  const seed = applyChatProposalWithDiagnostics(
    session,
    {
      baseRevision: 0,
      evidence: [{ id: "ev-1", sourceIndex: 0, quote: "ניהול תורים" }],
      items: [
        {
          id: "item-1",
          label: "יכולת",
          value: "ניהול תורים",
          evidenceIds: ["ev-1"],
          dependsOnItemIds: [],
        },
      ],
      issues: [
        {
          id: "shared-topic",
          topic: "shared-topic",
          kind: "gap",
          description: "איך יישלחו התראות SMS?",
          evidenceIds: ["ev-1"],
          dependsOnItemIds: [],
        },
      ],
    },
    "seed-call"
  )
  assert.equal(seed.result.accepted, true)

  // 1) duplicate_evidence_id (colliding with existing evidence ID, and repeating in batch)
  const dupExistingEv = applyChatProposalWithDiagnostics(
    session,
    {
      baseRevision: 1,
      evidence: [{ id: "ev-1", sourceIndex: 0, quote: "התראות SMS" }],
      items: [
        {
          id: "item-2",
          label: "התראות",
          value: "SMS",
          evidenceIds: ["ev-1"],
          dependsOnItemIds: [],
        },
      ],
      issues: [],
    },
    "dup-ev-existing"
  )
  assert.equal(dupExistingEv.result.accepted, false)
  assert.equal(dupExistingEv.reason, "duplicate_evidence_id")

  const dupInBatchEv = applyChatProposalWithDiagnostics(
    session,
    {
      baseRevision: 1,
      evidence: [
        { id: "ev-2", sourceIndex: 0, quote: "ניהול תורים" },
        { id: "ev-2", sourceIndex: 0, quote: "התראות SMS" },
      ],
      items: [
        {
          id: "item-2",
          label: "התראות",
          value: "SMS",
          evidenceIds: ["ev-2"],
          dependsOnItemIds: [],
        },
      ],
      issues: [],
    },
    "dup-ev-batch"
  )
  assert.equal(dupInBatchEv.result.accepted, false)
  assert.equal(dupInBatchEv.reason, "duplicate_evidence_id")

  // 2) duplicate_item_id (colliding with existing item ID AND colliding with existing issue ID)
  for (const collidingItemId of ["item-1", "shared-topic"]) {
    const dupItem = applyChatProposalWithDiagnostics(
      session,
      {
        baseRevision: 1,
        evidence: [],
        items: [
          {
            id: collidingItemId,
            label: "התנגשות",
            value: "ערך",
            evidenceIds: [],
            dependsOnItemIds: [],
          },
        ],
        issues: [],
      },
      `dup-item-${collidingItemId}`
    )
    assert.equal(dupItem.result.accepted, false)
    assert.equal(dupItem.reason, "duplicate_item_id")
  }

  // 3) duplicate_issue_id (colliding with existing issue ID AND colliding with existing/batch item ID)
  for (const [id, items] of [
    ["shared-topic", []],
    ["item-1", []],
    [
      "batch-shared",
      [
        {
          id: "batch-shared",
          label: "פריט",
          value: "ערך",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
      ],
    ],
  ]) {
    const dupIssue = applyChatProposalWithDiagnostics(
      session,
      {
        baseRevision: 1,
        evidence: [],
        items,
        issues: [
          {
            id,
            topic: "other-topic",
            kind: "gap",
            description: "סוגיה מתנגשת?",
            evidenceIds: [],
            dependsOnItemIds: [],
          },
        ],
      },
      `dup-issue-${id}`
    )
    assert.equal(dupIssue.result.accepted, false)
    assert.equal(dupIssue.reason, "duplicate_issue_id")
  }

  // 4) duplicate_reference_id (duplicate in evidenceIds or dependsOnItemIds)
  const dupRefEvidence = applyChatProposalWithDiagnostics(
    session,
    {
      baseRevision: 1,
      evidence: [],
      items: [
        {
          id: "item-ref-ev",
          label: "הפניה",
          value: "ערך",
          evidenceIds: ["ev-1", "ev-1"],
          dependsOnItemIds: [],
        },
      ],
      issues: [],
    },
    "dup-ref-ev"
  )
  assert.equal(dupRefEvidence.result.accepted, false)
  assert.equal(dupRefEvidence.reason, "duplicate_reference_id")

  const dupRefDep = applyChatProposalWithDiagnostics(
    session,
    {
      baseRevision: 1,
      evidence: [],
      items: [],
      issues: [
        {
          id: "issue-ref-dep",
          topic: "ref-dep",
          kind: "gap",
          description: "שאלה?",
          evidenceIds: [],
          dependsOnItemIds: ["item-1", "item-1"],
        },
      ],
    },
    "dup-ref-dep"
  )
  assert.equal(dupRefDep.result.accepted, false)
  assert.equal(dupRefDep.reason, "duplicate_reference_id")
})
