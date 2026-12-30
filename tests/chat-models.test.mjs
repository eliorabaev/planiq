import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"
import { readUIMessageStream } from "ai"

import { GEMINI_MODEL, getChatModels, isModelAllowed } from "../lib/models.ts"
import { replayProjectSession } from "../lib/project-state.ts"
import { renovationTranscript } from "./fixtures/transcripts.ts"

const gatewayIds = ["anthropic/claude-sonnet-5", "openai/gpt-5.6-terra"]
const opening = "אנחנו מרפאה קטנה וצריכים מערכת לקביעת תורים."
const intake = {
  id: "intake",
  role: "user",
  parts: [{ type: "text", text: opening }],
}
const modelUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL.id}:generateContent`

async function loadRoute(relativePath) {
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
    return (await import(relativePath)).POST
  } finally {
    hooks.deregister()
  }
}

const loadChatRoute = () => loadRoute("../app/api/chat/route.ts")
const loadBriefRoute = () => loadRoute("../app/api/brief/route.ts")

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

function briefRequest(messages, options = {}) {
  return new Request("http://localhost/api/brief", {
    method: "POST",
    body: JSON.stringify({
      model: GEMINI_MODEL.id,
      messages,
      ...options,
    }),
  })
}

function geminiText(text) {
  return Response.json({
    candidates: [
      {
        content: { role: "model", parts: [{ text }] },
        finishReason: "STOP",
      },
    ],
    usageMetadata: {
      promptTokenCount: 180,
      candidatesTokenCount: 45,
      totalTokenCount: 225,
    },
  })
}

function geminiJson(payload) {
  return geminiText(JSON.stringify(payload))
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

test("natural interview sends full conversation history without tools or per-turn extraction", async (t) => {
  setupProduction(t)
  process.env.PLANIQ_DEBUG_LOGS = "1"
  t.after(() => {
    delete process.env.PLANIQ_DEBUG_LOGS
  })
  const logs = []
  t.mock.method(console, "info", (line) => logs.push(String(line)))
  const post = await loadChatRoute()

  const q1 = "האם גם המזכירה וגם המטופלים יקבעו תורים?"
  const a1 = "המזכירה במרפאה קובעת תורים. גם המטופלים קובעים בעצמם באינטרנט."
  const q2 = "האם צריך יומן נפרד לכל מטפל?"

  const replies = [q1, q2]
  const seenContents = []
  const fetchStub = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), modelUrl)
    const wire = JSON.parse(options.body)
    assert.equal(wire.tools, undefined)
    assert.equal(wire.generationConfig?.responseSchema, undefined)
    seenContents.push(wire.contents)
    return geminiText(replies.shift())
  })

  const turn1 = await readTurn(await post(request([intake])))
  assert.equal(
    turn1.parts.find((p) => p.type === "text")?.text,
    q1
  )
  assert.ok(
    turn1.parts.every(
      (p) => p.type !== "tool-update_project_state" && p.type !== "tool-ask_user"
    )
  )

  const user2 = { id: "u2", role: "user", parts: [{ type: "text", text: a1 }] }
  const turn2 = await readTurn(await post(request([intake, turn1, user2])))
  assert.equal(
    turn2.parts.find((p) => p.type === "text")?.text,
    q2
  )
  assert.equal(fetchStub.mock.callCount(), 2)
  assert.equal(seenContents[0].length, 1)
  assert.equal(seenContents[1].length, 3)
  assert.equal(seenContents[1][0].parts[0].text, opening)
  assert.equal(seenContents[1][1].parts[0].text, q1)
  assert.equal(seenContents[1][2].parts[0].text, a1)
  assert.ok(logs.every((line) => !line.includes(opening) && !line.includes(a1)))
})

test("legacy signed questionnaire history remains usable as plain conversational context", async (t) => {
  setupProduction(t)
  const post = await loadChatRoute()
  const fetchStub = t.mock.method(globalThis, "fetch", async (_url, options) => {
    const { contents } = JSON.parse(options.body)
    const combined = contents.map((c) => c.parts[0].text).join("\n")
    assert.match(combined, /האם תגורו בדירה בזמן השיפוץ\?/)
    assert.match(combined, /נישאר בדירה בזמן השיפוץ/)
    return geminiText("האם יש מגבלות שעות עבודה בבניין?")
  })

  const reply = await readTurn(await post(request(renovationTranscript)))
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.match(
    reply.parts.find((p) => p.type === "text")?.text ?? "",
    /מגבלות שעות עבודה/
  )
})

test("invalid requests fail before Gemini, and a summary or finish request skips Gemini", async (t) => {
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
  for (const finishText of ["סיכום בבקשה", "רוצה לסיים עכשיו"]) {
    const reply = await readTurn(
      await post(
        request([
          intake,
          {
            id: "summary",
            role: "user",
            parts: [{ type: "text", text: finishText }],
          },
        ])
      )
    )
    assert.ok(
      reply.parts.some(
        (part) => part.type === "text" && part.text.includes(opening)
      )
    )
  }
  assert.equal(fetchStub.mock.callCount(), 0)
})

test("POST /api/brief runs one extraction call, maps unknown/deferred, invalidates superseded items, and preserves human authority", async (t) => {
  setupProduction(t)
  const postBrief = await loadBriefRoute()

  const messages = [
    intake,
    {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: "מי קובע תורים במרפאה?" }],
    },
    {
      id: "u1",
      role: "user",
      parts: [
        {
          type: "text",
          text: "המזכירה במרפאה קובעת תורים. גם המטופלים קובעים בעצמם באינטרנט. אנחנו רוצים לשלוח תזכורות ב-SMS.",
        },
      ],
    },
    {
      id: "a2",
      role: "assistant",
      parts: [{ type: "text", text: "מה לגבי תשלום מקוון וחיבור להנהלת חשבונות?" }],
    },
    {
      id: "u2",
      role: "user",
      parts: [
        {
          type: "text",
          text: "עוד לא החלטתי לגבי תשלום מקוון. חיבור להנהלת חשבונות נדחה לשלב הבא. עדכון: במקום SMS אנחנו רוצים תזכורות בוואטסאפ בלבד.",
        },
      ],
    },
  ]

  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    geminiJson({
      requirements: [
        {
          label: "קביעת תורים על ידי מזכירה",
          value: "המזכירה במרפאה קובעת תורים.",
          quote: "המזכירה במרפאה קובעת תורים.",
          kind: "stated",
        },
        {
          label: "קביעת תורים עצמית למטופלים",
          value: "גם המטופלים קובעים בעצמם באינטרנט.",
          quote: "גם המטופלים קובעים בעצמם באינטרנט.",
          kind: "stated",
        },
        {
          label: "ערוץ תזכורות",
          value: "תזכורות בוואטסאפ בלבד",
          quote: "עדכון: במקום SMS אנחנו רוצים תזכורות בוואטסאפ בלבד.",
          kind: "interpretation",
        },
      ],
      superseded: [
        {
          label: "ערוץ תזכורות",
          oldValue: "תזכורות ב-SMS",
          newValue: "תזכורות בוואטסאפ בלבד",
          oldQuote: "אנחנו רוצים לשלוח תזכורות ב-SMS.",
          newQuote: "עדכון: במקום SMS אנחנו רוצים תזכורות בוואטסאפ בלבד.",
        },
      ],
      unresolvedDecisions: [
        {
          topic: "online_payment",
          label: "תשלום מקוון בעת קביעת תור",
          kind: "gap",
          status: "unknown",
          quote: "עוד לא החלטתי לגבי תשלום מקוון.",
        },
        {
          topic: "accounting_integration",
          label: "חיבור להנהלת חשבונות",
          kind: "gap",
          status: "deferred",
          quote: "חיבור להנהלת חשבונות נדחה לשלב הבא.",
        },
      ],
    })
  )

  const body = await (await postBrief(briefRequest(messages))).json()
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.equal(body.mode, "deterministic")
  assert.equal(body.fallback, false)
  assert.ok(body.extraction?.output?.accepted)

  // Replay the extracted tool part to verify canonical state transitions.
  const withExtraction = [
    ...messages,
    {
      id: "ext-msg",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          toolCallId: body.extraction.toolCallId,
          state: "output-available",
          input: body.extraction.input,
          output: body.extraction.output,
        },
      ],
    },
  ]
  const session = replayProjectSession(withExtraction)
  assert.equal(session.validTranscript, true)

  const activeItems = session.state.items.filter(
    ({ status }) => status !== "invalidated"
  )
  const invalidatedItems = session.state.items.filter(
    ({ status }) => status === "invalidated"
  )
  assert.equal(activeItems.length, 3)
  assert.ok(activeItems.every(({ status }) => status === "proposed"))
  assert.equal(invalidatedItems.length, 1)
  assert.equal(invalidatedItems[0].value, "תזכורות ב-SMS")
  assert.ok(invalidatedItems[0].evidenceIds.length > 0)

  const byTopic = new Map(
    session.state.issues.map((issue) => [issue.topic, issue])
  )
  assert.equal(byTopic.get("online_payment")?.status, "unknown")
  assert.equal(byTopic.get("accounting_integration")?.status, "deferred")

  assert.match(body.markdown, /תזכורות בוואטסאפ בלבד/)
  assert.doesNotMatch(body.markdown, /SMS/)
  assert.match(body.markdown, /טרם ידוע/)
  assert.match(body.markdown, /נדחה להמשך/)
})

test("draft groups explicit paraphrases and refresh replaces an earlier captured price", async (t) => {
  setupProduction(t)
  const post = await loadBriefRoute()
  const oldQuote = "תספורת גברים עולה שבעים שקלים."
  const newQuote = "במקום 70 ₪, המחיר לתספורת גברים הוא 80 ₪."
  const openingHours = "אנחנו פתוחים מ-08:00 עד 20:00."
  const messages = [
    { id: "intake", role: "user", parts: [{ type: "text", text: `${oldQuote} ${openingHours}` }] },
  ]
  const fetchStub = t.mock.method(globalThis, "fetch", async () => geminiJson({
    requirements: [
      { label: "תספורת גברים", value: "70 ₪", quote: oldQuote, kind: "paraphrased" },
      { label: "שעות פתיחה", value: "08:00–20:00", quote: openingHours, kind: "paraphrased" },
    ],
    superseded: [],
    unresolvedDecisions: [],
  }))
  const first = await (await post(briefRequest(messages))).json()
  assert.equal(first.fallback, false)
  assert.match(first.markdown, /## שירותים ומחירים\n\n- \*\*תספורת גברים:\*\* 70 ₪/u)
  assert.match(first.markdown, /## שעות פעילות\n\n- \*\*שעות פתיחה:\*\* 08:00–20:00/u)
  assert.doesNotMatch(first.markdown, /פרטים לבדיקה|ממתין לאישור|PROP-\d+/u)

  const extractionMessage = ({ toolCallId, input, output }, id) => ({
    id, role: "assistant", parts: [{
      type: "tool-update_project_state", toolCallId, state: "output-available", input, output,
    }],
  })
  const continued = [
    ...messages,
    extractionMessage(first.extraction, "draft-one"),
    { id: "new-price", role: "user", parts: [{ type: "text", text: newQuote }] },
  ]
  fetchStub.mock.mockImplementationOnce(async () => geminiJson({
    requirements: [],
    superseded: [{ label: "תספורת גברים", oldValue: "70 ₪", newValue: "80 ₪", oldQuote, newQuote }],
    unresolvedDecisions: [],
  }))
  const refreshed = await (await post(briefRequest(continued, { trigger: "regenerate" }))).json()
  assert.equal(refreshed.fallback, false)
  assert.match(refreshed.markdown, /## שירותים ומחירים\n\n- \*\*תספורת גברים:\*\* 80 ₪/u)
  assert.match(refreshed.markdown, /08:00–20:00/u)
  assert.doesNotMatch(refreshed.markdown, /70 ₪|שבעים שקלים/u)
  const replayed = replayProjectSession([...continued, extractionMessage(refreshed.extraction, "draft-two")])
  assert.equal(replayed.state.items.find(({ value }) => value === "70 ₪")?.status, "invalidated")
  assert.equal(replayed.state.items.find(({ value }) => value === "80 ₪")?.status, "proposed")
})

test("subsequent extraction preserves human corrections and rejects fabricated quotes transparently", async (t) => {
  setupProduction(t)
  const postBrief = await loadBriefRoute()

  const depositOpening = {
    id: "s3-open",
    role: "user",
    parts: [
      {
        type: "text",
        text: "מערכת להזמנות אולם חתונות. בטופס הנוכחי רשומה מקדמה של 2,000 ש״ח.",
      },
    ],
  }
  const initialMessages = [
    depositOpening,
    {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: "מה קיבולת האולם?" }],
    },
    {
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "אפשר לארח עד 250 אורחים." }],
    },
  ]

  // 1) Fabricated quote extraction fails transparently without inventing requirements.
  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    geminiJson({
      requirements: [
        {
          label: "קייטרינג חיצוני",
          value: "אסור להביא קייטרינג חיצוני",
          quote: "ציטוט שלא הופיע בשיחה",
          kind: "stated",
        },
      ],
      superseded: [],
      unresolvedDecisions: [],
    })
  )
  const rejected = await (await postBrief(briefRequest(initialMessages))).json()
  assert.equal(rejected.fallback, true)
  assert.equal(rejected.fallbackReason, "extraction_rejected")
  assert.equal(rejected.extraction, null)
  assert.doesNotMatch(rejected.markdown, /קייטרינג/)

  // 2) Valid first extraction produces proposed deposit (2,000) and capacity (250).
  fetchStub.mock.mockImplementationOnce(async () =>
    geminiJson({
      requirements: [
        {
          label: "מקדמה",
          value: "2,000 ש״ח",
          quote: "בטופס הנוכחי רשומה מקדמה של 2,000 ש״ח.",
          kind: "interpretation",
        },
      ],
      superseded: [],
      unresolvedDecisions: [],
    })
  )
  const first = await (await postBrief(briefRequest(initialMessages))).json()
  assert.equal(first.fallback, false)

  const afterFirst = [
    ...initialMessages,
    {
      id: "ext-1",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          toolCallId: first.extraction.toolCallId,
          state: "output-available",
          input: first.extraction.input,
          output: first.extraction.output,
        },
      ],
    },
  ]
  const session1 = replayProjectSession(afterFirst)
  const depositItem = session1.state.items.find(({ label }) => label === "מקדמה")
  assert.ok(depositItem)
  assert.equal(depositItem.status, "proposed")

  // 3) Human corrects deposit to 1,500 ש״ח, then a second extraction runs.
  const decisions = [
    {
      afterOperationId: session1.lastToolOperationId,
      operation: {
        version: 1,
        projectId: session1.state.projectId,
        baseRevision: session1.state.revision,
        id: "decision:fix-deposit",
        type: "correct",
        itemId: depositItem.id,
        value: "1,500 ש״ח",
        evidence: [],
        evidenceIds: [],
      },
    },
  ]

  fetchStub.mock.mockImplementationOnce(async () =>
    geminiJson({
      requirements: [
        {
          label: "מקדמה",
          value: "2,000 ש״ח",
          quote: "בטופס הנוכחי רשומה מקדמה של 2,000 ש״ח.",
          kind: "interpretation",
        },
        {
          label: "קיבולת האולם",
          value: "אפשר לארח עד 250 אורחים.",
          quote: "אפשר לארח עד 250 אורחים.",
          kind: "stated",
        },
      ],
      superseded: [],
      unresolvedDecisions: [],
    })
  )
  const second = await (
    await postBrief(briefRequest(afterFirst, { projectDecisions: decisions }))
  ).json()
  assert.equal(second.fallback, false)
  const afterBackground = second.markdown.slice(
    second.markdown.indexOf("## היקף הפרויקט")
  )
  assert.match(afterBackground, /1,500 ש״ח/)
  assert.doesNotMatch(afterBackground, /2,000 ש״ח/)
  assert.match(afterBackground, /250 אורחים/)
})
