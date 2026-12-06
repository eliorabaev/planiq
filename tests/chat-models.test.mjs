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
    ambiguities: [],
    unresolvedDecisions: [],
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
