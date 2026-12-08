import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"
import {
  lastAssistantMessageIsCompleteWithToolCalls,
  readUIMessageStream,
} from "ai"

import { GEMINI_MODEL, getChatModels, isModelAllowed } from "../lib/models.ts"
import { replayProjectSession } from "../lib/project-state.ts"

const gatewayIds = ["anthropic/claude-sonnet-5", "openai/gpt-5.6-terra"]
const opening = "אנחנו מרפאה קטנה וצריכים מערכת לקביעת תורים."
const intake = {
  id: "intake",
  role: "user",
  parts: [{ type: "text", text: opening }],
}
const modelUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL.id}:generateContent`

async function loadChatRoute() {
  const root = new URL("../", import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/tools")
        return nextResolve(new URL("tools/index.ts", root).href, context)
      if (specifier.startsWith("@/")) {
        return nextResolve(
          new URL(`${specifier.slice(2)}.ts`, root).href,
          context
        )
      }
      if (
        specifier.startsWith("./") &&
        context.parentURL?.startsWith(new URL("tools/", root).href)
      ) {
        return nextResolve(`${specifier}.ts`, context)
      }
      return nextResolve(specifier, context)
    },
  })
  try {
    return (await import("../app/api/chat/route.ts")).POST
  } finally {
    hooks.deregister()
  }
}

function setupProduction(t, key = "offline-test-key") {
  const env = {
    NODE_ENV: process.env.NODE_ENV,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  }
  process.env.NODE_ENV = "production"
  process.env.GEMINI_API_KEY = key
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
}

function request(messages = [intake], options = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ messages, ...options }),
  })
}

function modelTurn(fields = {}) {
  return {
    facts: [],
    changes: [],
    decisions: [],
    resolvedIssues: [],
    nextQuestion: null,
    ...fields,
  }
}

function gemini(result) {
  return Response.json({
    candidates: [
      {
        content: { role: "model", parts: [{ text: JSON.stringify(result) }] },
        finishReason: "STOP",
      },
    ],
    usageMetadata: {
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      totalTokenCount: 120,
    },
  })
}

async function readTurn(response, previous) {
  assert.equal(response.status, 200)
  const chunks = (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)))
  assert.equal(chunks.at(-1)?.type, "finish", JSON.stringify(chunks))
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  let message
  for await (const current of readUIMessageStream({
    message: previous,
    stream,
  }))
    message = current
  assert.ok(message)
  return message
}

test("production offers only configured Gemini and development keeps Gateway choices", () => {
  assert.deepEqual(getChatModels(true, true), [GEMINI_MODEL])
  assert.deepEqual(getChatModels(false, true), [])
  assert.deepEqual(
    getChatModels(true, false).map(({ id }) => id),
    [GEMINI_MODEL.id, ...gatewayIds]
  )
  assert.deepEqual(
    getChatModels(false, false).map(({ id }) => id),
    gatewayIds
  )
  for (const model of gatewayIds) {
    assert.equal(isModelAllowed(model, true), false)
    assert.equal(isModelAllowed(model, false), true)
  }
})

test("production fails closed without a key and never retries or falls back on Gemini errors", async (t) => {
  setupProduction(t, " ")
  const post = await loadChatRoute()
  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { message: "Synthetic provider failure" } },
      { status: 503 }
    )
  )
  for (const model of [undefined, GEMINI_MODEL.id]) {
    const response = await post(request([intake], { model }))
    assert.equal(response.status, 503)
    assert.match((await response.json()).error, /הצ׳אט אינו זמין/)
  }
  process.env.GEMINI_API_KEY = " offline-test-key "
  for (const model of [
    ...gatewayIds,
    "google/gemini-3.5-flash-lite",
    "gemini-pro",
  ]) {
    assert.equal((await post(request([intake], { model }))).status, 400)
  }
  assert.equal(fetchStub.mock.callCount(), 0)
  const response = await post(request())
  assert.equal(response.status, 200)
  assert.match(await response.text(), /לא הצלחנו לקבל תשובה/)
  assert.equal(fetchStub.mock.callCount(), 1)
  const {
    arguments: [url, options],
  } = fetchStub.mock.calls[0]
  assert.equal(String(url), modelUrl)
  assert.equal(
    new Headers(options.headers).get("x-goog-api-key"),
    "offline-test-key"
  )
})

test("one structured generation per turn preserves a real questionnaire continuation and an S1 replacement", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const method = "המזכירה במרפאה קובעת תורים"
  const oldChannel = "אנחנו רוצים לשלוח תזכורות ב-SMS"
  const newChannel = "אנחנו רוצים תזכורות בוואטסאפ בלבד"
  const update = `עדכון: במקום SMS ${newChannel}.`
  const answers = [`${method}. ${oldChannel}.`, update]
  const firstQuestion = "איך קובעים תורים ושולחים תזכורות במרפאה?"
  const availability = "איך נקבעת הזמינות של כל מטפל?"
  const choices = ["לפי יומן אישי", "לפי שעות המרפאה", "המזכירה מגדירה ידנית"]
  const replies = [
    modelTurn({ nextQuestion: { question: firstQuestion, choices: [] } }),
    modelTurn({
      facts: [
        { label: "קביעת תורים", value: method, quote: method, kind: "stated" },
        {
          label: "ערוץ תזכורות",
          value: oldChannel,
          quote: oldChannel,
          kind: "stated",
        },
      ],
      nextQuestion: { question: availability, choices },
    }),
    modelTurn({
      nextQuestion: {
        question: "כמה זמן לפני התור תישלח התזכורת?",
        choices: [],
      },
    }),
  ]
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const wire = JSON.parse(options.body)
    assert.equal(wire.tools, undefined)
    assert.equal(wire.contents.length, 1)
    assert.equal(wire.contents[0].role, "user")
    const prompt = JSON.parse(wire.contents[0].parts[0].text)
    assert.equal(prompt.baseRevision, undefined)
    assert.equal(prompt.sources, undefined)
    assert.equal(prompt.evidence, undefined)
    if (prompt.latestAnswer.answer === update) {
      const target = prompt.currentFacts.find(
        ({ value }) => value === oldChannel
      )
      assert.ok(target)
      replies[0].changes.push({
        itemId: target.id,
        value: newChannel,
        quote: update,
        priorQuote: "SMS",
      })
    }
    return gemini(replies.shift())
  })

  let assistant = await readTurn(await post(request()))
  for (const [index, answer] of answers.entries()) {
    const pending = assistant.parts.findLast(
      (part) => part.type === "tool-ask_user"
    )
    assert.equal(pending.state, "input-available")
    assert.deepEqual(pending.input.questions, [
      index === 0
        ? { question: firstQuestion, choices: [] }
        : { question: availability, choices },
    ])
    assert.equal(
      lastAssistantMessageIsCompleteWithToolCalls({
        messages: [intake, assistant],
      }),
      false
    )
    pending.state = "output-available"
    pending.output = [{ question: pending.input.questions[0].question, answer }]
    assert.equal(
      lastAssistantMessageIsCompleteWithToolCalls({
        messages: [intake, assistant],
      }),
      true
    )
    const previous = assistant
    assistant = await readTurn(
      await post(request([intake, previous])),
      previous
    )
    assert.equal(assistant.id, previous.id)
    assert.equal(fetchStub.mock.callCount(), index + 2)
  }
  const session = replayProjectSession([intake, assistant])
  assert.equal(session.validTranscript, true)
  assert.deepEqual(
    session.state.items
      .filter(({ status }) => status !== "invalidated")
      .map(({ value }) => value)
      .sort(),
    [method, newChannel].sort()
  )
  assert.equal(
    assistant.parts.findLast((part) => part.type === "tool-ask_user").input
      .questions[0].question,
    "כמה זמן לפני התור תישלח התזכורת?"
  )
  assert.equal(replies.length, 0)
})

test("discovery sends completed and deferred coverage and selects an independent alternative after a repeated topic", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const primary = {
    topic: "appointment_scheduling",
    topicLabel: "כללי קביעת תורים",
    question: "איך קובעים תורים?",
    choices: [],
  }
  const alternative = {
    topic: "staff_availability",
    topicLabel: "זמינות המטפלים",
    question: "איך נקבעת הזמינות של כל מטפל?",
    choices: [],
  }
  let turnNumber = 0
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const { contents } = JSON.parse(options.body)
    const context = JSON.parse(contents[0].parts[0].text)
    turnNumber += 1
    if (turnNumber === 1) {
      assert.equal(context.topicCoverage, undefined)
      return gemini(
        modelTurn({
          decisions: [
            {
              ref: "d1",
              topic: "calendar_sync",
              label: "האם צריך חיבור ליומן חיצוני?",
              kind: "gap",
            },
            {
              ref: "d2",
              topic: "approval_roles",
              label: "מי מאשר שינוי בתורים?",
              kind: "gap",
            },
          ],
          nextQuestion: primary,
        })
      )
    }
    const statuses = context.exploredTopics.map(({ status }) => status)
    assert.ok(
      statuses.includes("answered"),
      JSON.stringify(context.exploredTopics)
    )
    assert.ok(
      statuses.includes("unknown"),
      JSON.stringify(context.exploredTopics)
    )
    assert.ok(
      statuses.includes("deferred"),
      JSON.stringify(context.exploredTopics)
    )
    assert.ok(
      context.exploredTopics.some(
        ({ topic, status }) => topic === primary.topic && status === "answered"
      )
    )
    return gemini(
      modelTurn({
        nextQuestion: primary,
        alternativeQuestion: alternative,
      })
    )
  })

  const first = await readTurn(await post(request()))
  const firstQuestion = first.parts.findLast(
    (part) => part.type === "tool-ask_user"
  )
  firstQuestion.state = "output-available"
  firstQuestion.output = [
    { question: primary.question, answer: "המזכירה קובעת לפי יומן אישי" },
  ]
  const update = first.parts.findLast(
    (part) => part.type === "tool-update_project_state"
  )
  assert.ok(firstQuestion?.input.issueId)
  assert.ok(update?.output?.operationId)
  const initialSession = replayProjectSession([intake, first])
  const decisionIssue = initialSession.state.issues.find(
    ({ description }) => description === "האם צריך חיבור ליומן חיצוני?"
  )
  const unknownIssue = initialSession.state.issues.find(
    ({ description }) => description === "מי מאשר שינוי בתורים?"
  )
  assert.ok(decisionIssue && unknownIssue)
  // Local decisions are anchored immediately after the discovery operation,
  // before replay applies the questionnaire answer from this assistant turn.
  let revision = initialSession.state.revision - 1
  const projectDecisions = [
    {
      afterOperationId: update.output.operationId,
      operation: {
        version: 1,
        projectId: initialSession.state.projectId,
        id: "decision:mark-question-unknown",
        baseRevision: revision++,
        type: "set-issue-status",
        issueId: decisionIssue.id,
        status: "unknown",
      },
    },
    {
      afterOperationId: update.output.operationId,
      operation: {
        version: 1,
        projectId: initialSession.state.projectId,
        id: "decision:defer-calendar-decision",
        baseRevision: revision,
        type: "set-issue-status",
        issueId: unknownIssue.id,
        status: "deferred",
      },
    },
  ]
  const second = await readTurn(
    await post(request([intake, first], { projectDecisions })),
    first
  )
  const asked = second.parts.findLast((part) => part.type === "tool-ask_user")
  assert.deepEqual(asked.input.questions, [
    { question: alternative.question, choices: [] },
  ])
  assert.equal(fetchStub.mock.callCount(), 2)
})

test("legacy signed questionnaire history remains usable as plain context", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const question = "מה כלול בשיפוץ?"
  const legacy = {
    id: "legacy",
    role: "assistant",
    parts: [
      { type: "reasoning", text: "Earlier model-only step" },
      {
        type: "tool-ask_user",
        toolCallId: "question",
        state: "output-available",
        input: {
          questions: [{ question, choices: ["מטבח", "סלון", "מרפסת"] }],
        },
        output: [{ question, answer: "מטבח" }],
        callProviderMetadata: { google: { thoughtSignature: "signed-call" } },
      },
    ],
  }
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const { contents } = JSON.parse(options.body)
    assert.deepEqual(
      contents.map(({ role }) => role),
      ["user"]
    )
    assert.deepEqual(JSON.parse(contents[0].parts[0].text).latestAnswer, {
      question,
      answer: "מטבח",
    })
    assert.doesNotMatch(options.body, /signed-call|Earlier model-only step/)
    return gemini(
      modelTurn({
        nextQuestion: {
          question: "איך המטבח ישמש בזמן השיפוץ?",
          choices: ["לא ידוע כרגע", "לא ידוע כרגע"],
        },
      })
    )
  })
  const assistant = await readTurn(
    await post(request([intake, legacy])),
    legacy
  )
  const followUp = assistant.parts.findLast(
    ({ type }) => type === "tool-ask_user"
  )
  assert.deepEqual(followUp.input.questions, [
    { question: "איך המטבח ישמש בזמן השיפוץ?", choices: [] },
  ])
  assert.equal(fetchStub.mock.callCount(), 1)
})

test("a wrap-up logs that Gemini supplied no candidate without recording the conversation", async (t) => {
  setupProduction(t)
  const previous = process.env.PLANIQ_DEBUG_LOGS
  process.env.PLANIQ_DEBUG_LOGS = "1"
  t.after(() => {
    if (previous === undefined) delete process.env.PLANIQ_DEBUG_LOGS
    else process.env.PLANIQ_DEBUG_LOGS = previous
  })
  const post = await loadChatRoute()
  const info = t.mock.method(console, "info", () => {})
  const fetchStub = t.mock.method(globalThis, "fetch", async () => gemini(modelTurn()))
  await readTurn(await post(request()))
  assert.equal(fetchStub.mock.callCount(), 1)
  const [line] = info.mock.calls[0].arguments
  assert.match(line, /discovery\.turn/)
  assert.doesNotMatch(line, new RegExp(opening))
  const log = JSON.parse(line.slice(line.indexOf("{")))
  assert.equal(log.questionOutcome, "no_question_proposed")
  assert.equal(log.questionCandidates, 0)
})

test("invalid requests fail before Gemini, and a summary request does not ask another question", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    assert.fail("unexpected provider call")
  )
  assert.equal(
    (await post(request([intake], { projectDecisions: null }))).status,
    400
  )
  assert.equal(
    (await post(request([{ ...intake, role: "system" }]))).status,
    400
  )
  const reply = await readTurn(
    await post(
      request([
        intake,
        {
          id: "summary",
          role: "user",
          parts: [{ type: "text", text: "סיכום בבקשה" }],
        },
      ])
    )
  )
  assert.ok(
    reply.parts.some(
      (part) => part.type === "text" && part.text.includes(opening)
    )
  )
  assert.ok(reply.parts.every((part) => part.type !== "tool-ask_user"))
  assert.equal(fetchStub.mock.callCount(), 0)
})

test("route preserves untruncated openIssues, blocks premature wrap-up, and respects explicit finish requests", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  let capturedContext
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const { contents } = JSON.parse(options.body)
    capturedContext = JSON.parse(contents[0].parts[0].text)
    return gemini(modelTurn())
  })

  // Seed 1 early open issue followed by 13 answered issues (>12 explored limit).
  const parts = []
  const seedInput = modelTurn({
    decisions: [
      {
        ref: "d1",
        topic: "cancellation_policy",
        label: "מה מדיניות ביטול תורים?",
        kind: "gap",
      },
    ],
  })
  const seedCallId = "discovery-turn:early-open"
  const seedSession = replayProjectSession([intake])
  const seedOut = {
    operationId: `tool:${seedCallId}`,
    accepted: true,
  }
  parts.push({
    type: "tool-update_project_state",
    toolCallId: seedCallId,
    state: "output-available",
    input: seedInput,
    output: seedOut,
  })
  for (let i = 0; i < 13; i++) {
    const callId = `discovery-turn:explored-${i}`
    const qText = `שאלה מספר ${i + 1}?`
    const turnInput = modelTurn({
      nextQuestion: {
        topic: `topic_${i}`,
        topicLabel: `נושא ${i + 1}`,
        question: qText,
        choices: [],
      },
    })
    const probe = replayProjectSession([
      intake,
      { id: "history", role: "assistant", parts },
    ])
    // Determine the issueId that replay will assign to this question.
    const nextParts = [
      ...parts,
      {
        type: "tool-update_project_state",
        toolCallId: callId,
        state: "output-available",
        input: turnInput,
        output: { operationId: `tool:${callId}`, accepted: true },
      },
    ]
    const afterUpdate = replayProjectSession([
      intake,
      { id: "history", role: "assistant", parts: nextParts },
    ])
    const created = afterUpdate.state.issues.find(
      ({ topic }) => topic === `topic_${i}`
    )
    assert.ok(created && probe.validTranscript)
    parts.push(nextParts.at(-1), {
      type: "tool-ask_user",
      toolCallId: `ask-explored-${i}`,
      state: "output-available",
      input: {
        issueId: created.id,
        questions: [{ question: qText, choices: [] }],
      },
      output: [{ question: qText, answer: `תשובה ${i + 1}` }],
    })
  }
  const historyMessage = { id: "history", role: "assistant", parts }
  const beforeRoute = replayProjectSession([intake, historyMessage])
  const earlyOpen = beforeRoute.state.issues.find(
    ({ description }) => description === "מה מדיניות ביטול תורים?"
  )
  assert.ok(earlyOpen && seedSession.validTranscript)

  // Even when Gemini returns nextQuestion: null, the route must ask the remaining open issue
  // instead of wrapping up, and must have exposed it in openIssues despite 13 newer explored issues.
  const turn = await readTurn(
    await post(request([intake, historyMessage])),
    historyMessage
  )
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.equal(capturedContext.exploredTopics.length, 12)
  assert.ok(
    capturedContext.exploredTopics.every(({ status }) => status !== "open")
  )
  assert.deepEqual(
    capturedContext.openIssues.map(({ id }) => id),
    [earlyOpen.id]
  )
  const asked = turn.parts.findLast((part) => part.type === "tool-ask_user")
  assert.equal(asked.state, "input-available")
  assert.equal(asked.input.issueId, earlyOpen.id)
  assert.equal(asked.input.questions[0].question, "מה מדיניות ביטול תורים?")

  // Explicit user request to finish/draft must still bypass discovery with zero Gemini calls.
  for (const finishText of ["אפשר טיוטה", "סיימתי"]) {
    const finishReply = await readTurn(
      await post(
        request([
          intake,
          historyMessage,
          {
            id: `finish-${finishText.length}`,
            role: "user",
            parts: [{ type: "text", text: finishText }],
          },
        ])
      )
    )
    assert.ok(finishReply.parts.every((part) => part.type !== "tool-ask_user"))
    assert.ok(finishReply.parts.some((part) => part.type === "text"))
  }
  assert.equal(fetchStub.mock.callCount(), 1)
})

test("unified decisions prevent S1 paraphrased duplication and allow one answer to resolve multiple open issues in one provider call", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const answer =
    "המזכירה במרפאה קובעת תורים. אנחנו רוצים לשלוח תזכורות ב-SMS."
  let turnNumber = 0
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const { contents } = JSON.parse(options.body)
    const context = JSON.parse(contents[0].parts[0].text)
    turnNumber += 1
    if (turnNumber === 1) {
      return gemini(
        modelTurn({
          decisions: [
            {
              ref: "d1",
              topic: "scope",
              label: "יש להגדיר מה כלול בתוצאה הראשונה של הפרויקט",
              kind: "gap",
            },
            {
              ref: "d2",
              topic: "notifications",
              label: "ערוץ שליחת התזכורות",
              kind: "gap",
            },
          ],
          nextQuestion: {
            decisionRef: "d1",
            topic: "scope",
            question: "מה כלול בתוצאה הראשונה של הפרויקט?",
            choices: [],
          },
        })
      )
    }
    const notif = context.openIssues.find(
      ({ topic }) => topic === "notifications"
    )
    assert.ok(notif)
    return gemini(
      modelTurn({
        facts: [
          {
            label: "קביעת תורים",
            value: "המזכירה במרפאה קובעת תורים.",
            quote: "המזכירה במרפאה קובעת תורים.",
            kind: "stated",
          },
          {
            label: "ערוץ תזכורות",
            value: "אנחנו רוצים לשלוח תזכורות ב-SMS.",
            quote: "אנחנו רוצים לשלוח תזכורות ב-SMS.",
            kind: "stated",
          },
        ],
        resolvedIssues: [
          {
            issueId: notif.id,
            quote: "אנחנו רוצים לשלוח תזכורות ב-SMS.",
          },
        ],
        nextQuestion: null,
      })
    )
  })

  const first = await readTurn(await post(request()))
  assert.equal(fetchStub.mock.callCount(), 1)
  const afterFirst = replayProjectSession([intake, first])
  assert.equal(afterFirst.state.issues.length, 2)
  const asked = first.parts.findLast((part) => part.type === "tool-ask_user")
  assert.equal(asked.input.issueId, afterFirst.state.issues[0].id)

  asked.state = "output-available"
  asked.output = [{ question: asked.input.questions[0].question, answer }]
  const second = await readTurn(
    await post(request([intake, first])),
    first
  )
  assert.equal(fetchStub.mock.callCount(), 2)
  const afterSecond = replayProjectSession([intake, second])
  assert.equal(
    afterSecond.state.issues.every(({ status }) => status === "answered"),
    true
  )
  assert.equal(
    afterSecond.state.items.every(({ status }) => status === "proposed"),
    true
  )
  assert.ok(second.parts.some((part) => part.type === "text"))
})
