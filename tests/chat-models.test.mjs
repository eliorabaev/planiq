import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

import { draftDiscoveryGaps } from "../lib/domain-profiles.ts"
import { GEMINI_MODEL, getChatModels, isModelAllowed } from "../lib/models.ts"
import { applyChatProposal, replayProjectSession } from "../lib/project-state.ts"

const gatewayIds = ["anthropic/claude-sonnet-5", "openai/gpt-5.6-terra"]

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
  for (const id of gatewayIds) {
    assert.equal(isModelAllowed(id, true), false)
    assert.equal(isModelAllowed(id, false), true)
  }
})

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

test("production chat fails closed without a key and sends only direct Gemini requests", async (t) => {
  const post = await loadChatRoute()
  const env = {
    NODE_ENV: process.env.NODE_ENV,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  }
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  process.env.NODE_ENV = "production"
  process.env.GEMINI_API_KEY = " "

  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { message: "Synthetic provider failure" } },
      { status: 400 }
    )
  )
  const intake = {
    id: "start",
    role: "user",
    parts: [{ type: "text", text: "מתכננים שיפוץ" }],
  }
  function chat(model, messages = [intake]) {
    return post(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          model,
          messages,
        }),
      })
    )
  }

  for (const model of [undefined, GEMINI_MODEL.id]) {
    const response = await chat(model)
    assert.equal(response.status, 503)
    assert.match((await response.json()).error, /הצ׳אט אינו זמין/)
  }
  process.env.GEMINI_API_KEY = " offline-test-key "
  for (const model of [
    ...gatewayIds,
    "google/gemini-3.5-flash-lite",
    "gemini-pro",
  ]) {
    assert.equal((await chat(model)).status, 400)
  }
  assert.equal(fetchStub.mock.callCount(), 0)

  const providerErrors = t.mock.method(console, "error", () => {})
  for (const model of [undefined, GEMINI_MODEL.id]) {
    const response = await chat(model)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /לא הצלחנו לקבל תשובה/)
  }
  assert.equal(providerErrors.mock.callCount(), 2)
  assert.equal(fetchStub.mock.callCount(), 2)
  for (const {
    arguments: [url, options],
  } of fetchStub.mock.calls) {
    assert.equal(
      String(url),
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL.id}:streamGenerateContent?alt=sse`
    )
    assert.equal(
      new Headers(options.headers).get("x-goog-api-key"),
      "offline-test-key"
    )
  }

  const question = "מה כלול בשיפוץ?"
  const reply = await chat(GEMINI_MODEL.id, [
    intake,
    {
      id: "continued",
      role: "assistant",
      parts: [
        { type: "reasoning", text: "Earlier model-only step" },
        { type: "step-start" },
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
        { type: "step-start" },
        { type: "text", text: "Unanswered model-only tail before retry" },
      ],
    },
  ])
  assert.equal(reply.status, 200)
  await reply.text()
  const { contents } = JSON.parse(fetchStub.mock.calls[2].arguments[1].body)
  assert.deepEqual(contents.map(({ role }) => role), ["user", "model", "user"])
  assert.equal(contents[1].parts[0].functionCall.name, "ask_user")
  assert.equal(contents[1].parts[0].thoughtSignature, "signed-call")
  assert.equal(contents[2].parts[0].functionResponse.name, "ask_user")
})

test("discovery prioritizes contextual gaps during the interview and before wrapping up", async (t) => {
  const post = await loadChatRoute()
  const previousKey = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = "offline-test-key"
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previousKey
  })

  const booking = "אני רוצה לפתח אפליקציה לקביעת תורים לעסק שלי."
  const bookingAnswers = [
    "לקוחות קובעים תורים בעצמם",
    "לא רלוונטי",
    "לא ידוע כרגע",
    "5000 שח",
    "סוף חודש ינואר 2027",
  ]
  const bookingFollowUp = {
    topic: "appointment_availability",
    description: "איך נקבע אילו שעות הלקוחות יכולים להזמין?",
  }
  const cases = [
    ["software", booking, bookingAnswers.slice(0, 1), bookingFollowUp],
    ["software", booking, bookingAnswers, bookingFollowUp],
    [
      "renovation",
      "מתכננים שיפוץ מטבח בדירה.",
      ["נמשיך לגור בדירה במהלך השיפוץ"],
      {
        topic: "temporary_kitchen_access",
        description: "באילו שעות צריך להשאיר גישה למטבח בזמן השיפוץ?",
      },
    ],
    ["software", booking, bookingAnswers],
  ]
  let providerOutput
  const fetchStub = t.mock.method(globalThis, "fetch", async () => {
    const body = providerOutput
    providerOutput = undefined
    const parts = body
      ? [{
          functionCall: { name: "update_project_state", args: body },
          thoughtSignature: "synthetic-signature",
        }]
      : [{ text: "אין לי סוגיה נוספת להציע." }]
    return new Response(
      "data: " + JSON.stringify({
        candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
      }) + "\n\n",
      { headers: { "content-type": "text/event-stream" } }
    )
  })

  for (const [profile, description, answers, followUp] of cases) {
    const intake = {
      id: "project",
      role: "user",
      parts: [{ type: "text", text: description }],
    }
    const start = replayProjectSession([intake])
    const issues = draftDiscoveryGaps(start.state, profile)
    const input = { baseRevision: 0, evidence: [], items: [], issues }
    const id = "discovery-local:issues"
    const turns = [intake, {
      id: "interview",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          state: "output-available",
          toolCallId: id,
          input,
          output: applyChatProposal(start, input, id),
        },
        ...answers.flatMap((answer, index) => [
          { type: "step-start" },
          {
            type: "tool-ask_user",
            state: "output-available",
            toolCallId: "discovery-local:answer-" + index,
            input: {
              issueId: issues[index].id,
              questions: [{ question: issues[index].description, choices: [] }],
            },
            output: [{ question: issues[index].description, answer }],
          },
        ]),
      ],
    }]
    const session = replayProjectSession(turns)
    const exhausted = answers.length === issues.length
    if (followUp) {
      providerOutput = {
        baseRevision: session.state.revision,
        evidence: [{ id: "follow-up-source", sourceIndex: 1, quote: answers[0] }],
        items: [],
        issues: [{
          id: followUp.topic,
          kind: "gap",
          ...followUp,
          evidenceIds: ["follow-up-source"],
          dependsOnItemIds: [],
        }],
      }
    }
    const before = fetchStub.mock.callCount()
    const response = await post(new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: turns }),
    }))
    assert.equal(response.status, 200)
    const chunks = (await response.text()).split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)))
    const requests = fetchStub.mock.calls.slice(before)
    const instructions = JSON.parse(requests[0].arguments[1].body)
      .systemInstruction.parts[0].text
    assert.match(instructions, new RegExp('"assessBeforeWrapUp":' + exhausted))
    assert.match(instructions, /נקודות מוצא בלבד/)
    assert.doesNotMatch(instructions, /"selectedIssue":/)
    assert.equal(requests.length, followUp ? 2 : 1)
    assert.ok(!chunks.some(({ type }) => type === "error"))
    const questions = chunks.filter(
      (part) => part.type === "tool-input-available" && part.toolName === "ask_user"
    )
    assert.deepEqual(
      questions.map((part) => part.input.questions[0].question),
      followUp ? [followUp.description] : []
    )
    const wrapUp = chunks.some(({ delta }) => delta?.includes("טרם ביררנו"))
    assert.equal(wrapUp, !followUp)
  }
})

test("POST /api/chat accepts natural questions for declarative dynamic issues and falls back contextually across domains", async (t) => {
  const post = await loadChatRoute()
  const previousKey = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = "offline-test-key"
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previousKey
  })

  // Unfamiliar domain (community podcast) + software domain:
  // 1) Declarative issue + natural ask_user -> emits model's natural question.
  // 2) Declarative issue + malformed ask_user (wrong issueId) -> emits contextual fallback, never generic text.
  const scenarios = [
    {
      name: "unfamiliar podcast domain with valid natural question",
      description: "אנחנו מקימים אולפן פודקאסט קהילתי לשידור פרקים שבועיים.",
      issue: {
        id: "podcast_acoustics",
        topic: "podcast_acoustics",
        description: "הגדרת תנאי האקוסטיקה וציוד ההקלטה הנדרשים לאולפן.",
      },
      modelAsk: {
        issueId: "podcast_acoustics",
        questions: [
          {
            question: "איזה ציוד הקלטה וטיפול אקוסטי כבר יש לכם במקום?",
            choices: [],
          },
        ],
      },
      expectedQuestion: "איזה ציוד הקלטה וטיפול אקוסטי כבר יש לכם במקום?",
    },
    {
      name: "software domain with declarative issue and malformed ask_user falls back contextually",
      description: "אני רוצה לפתח אפליקציה לקביעת תורים למספרה.",
      issue: {
        id: "barbershop_availability",
        topic: "barbershop_availability",
        description: "הגדרת אופן ניהול הזמינות והשעות הפנויות לקביעת תורים במספרה.",
      },
      modelAsk: {
        issueId: "wrong_issue_id",
        questions: [{ question: "שאלה לנושא אחר?", choices: [] }],
      },
      expectedQuestion:
        "מה צריך לקבוע לגבי הגדרת אופן ניהול הזמינות והשעות הפנויות לקביעת תורים במספרה?",
    },
  ]

  let queuedSteps = []
  t.mock.method(globalThis, "fetch", async () => {
    const parts = queuedSteps.shift() ?? [{ text: "בוצע." }]
    return new Response(
      "data: " +
        JSON.stringify({
          candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
        }) +
        "\n\n",
      { headers: { "content-type": "text/event-stream" } }
    )
  })

  for (const scenario of scenarios) {
    const intake = {
      id: "intake-1",
      role: "user",
      parts: [{ type: "text", text: scenario.description }],
    }
    queuedSteps = [
      [
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [
                { id: "ev-intake", sourceIndex: 0, quote: scenario.description },
              ],
              items: [],
              issues: [
                {
                  ...scenario.issue,
                  kind: "gap",
                  evidenceIds: ["ev-intake"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-1",
        },
      ],
      [
        {
          functionCall: {
            name: "ask_user",
            args: scenario.modelAsk,
          },
          thoughtSignature: "sig-2",
        },
      ],
    ]

    const response = await post(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
      })
    )
    assert.equal(response.status, 200, scenario.name)
    const chunks = (await response.text())
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)))
    const asked = chunks.filter(
      (part) =>
        part.type === "tool-input-available" && part.toolName === "ask_user"
    )
    assert.equal(asked.length, 1, scenario.name)
    assert.equal(asked[0].input.issueId, scenario.issue.id, scenario.name)
    assert.equal(
      asked[0].input.questions[0].question,
      scenario.expectedQuestion,
      scenario.name
    )
    assert.notEqual(
      asked[0].input.questions[0].question,
      "מה צריך לקבוע בנושא הפתוח?",
      scenario.name
    )
  }
})

function geminiSseResponse(parts) {
  return new Response(
    "data: " +
      JSON.stringify({
        candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
      }) +
      "\n\n",
    { headers: { "content-type": "text/event-stream" } }
  )
}

function geminiJsonResponse(parts) {
  return Response.json({
    candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
  })
}

function parseDataChunks(text) {
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)))
}

function parseSystemInstruction(fetchCall) {
  const body = JSON.parse(fetchCall.arguments[1].body)
  const raw = body.systemInstruction.parts[0].text
  const jsonStart = raw.indexOf("{")
  return JSON.parse(raw.slice(jsonStart))
}

function captureDebugLogs(t) {
  const previous = process.env.PLANIQ_DEBUG_LOGS
  process.env.PLANIQ_DEBUG_LOGS = "1"
  const logs = []
  const parseLine = (level, line) => {
    if (typeof line !== "string" || !line.startsWith("[planiq] ")) return
    const match = line.match(/^\[planiq\] (?:INFO|WARN) (\S+) (.*)$/)
    if (!match) return
    logs.push({
      level,
      event: match[1],
      raw: line,
      details: JSON.parse(match[2]),
    })
  }
  t.mock.method(console, "info", (line) => parseLine("info", line))
  t.mock.method(console, "warn", (line) => parseLine("warn", line))
  t.after(() => {
    if (previous === undefined) delete process.env.PLANIQ_DEBUG_LOGS
    else process.env.PLANIQ_DEBUG_LOGS = previous
  })
  return logs
}

function setupGeminiKey(t, value = "offline-test-key") {
  const previous = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = value
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previous
  })
}

test("curated gaps flow in-stream and via bounded recovery without leaking private text in debug logs", async (t) => {
  const post = await loadChatRoute()
  setupGeminiKey(t)
  const logs = captureDebugLogs(t)

  const secretBrief = "אנחנו פותחים סטודיו לקדרות שכונתית עם כבשן חשמלי."
  const intake = {
    id: "pottery-1",
    role: "user",
    parts: [{ type: "text", text: secretBrief }],
  }

  // Scenario A: Gemini receives eligibleCuratedGaps, creates the curated gap in-stream,
  // and formulates a contextual 3-choice question in 2 model calls (0 recovery calls).
  const inStreamQuestion = "מה התוצר המרכזי שצריך להשיק בגרסה הראשונה של הסטודיו?"
  const inStreamChoices = ["הזמנת סדנאות", "חנות כלים", "מנוי לחוגים"]
  const queue = [
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [],
              items: [],
              issues: [
                {
                  id: "discovery:scope",
                  topic: "scope",
                  kind: "gap",
                  description: "מה כלול בתוצאה הראשונה של הפרויקט?",
                  evidenceIds: [],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-curated-1",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "discovery:scope",
              questions: [
                { question: inStreamQuestion, choices: inStreamChoices },
              ],
            },
          },
          thoughtSignature: "sig-curated-2",
        },
      ]),
  ]

  const fetchStub = t.mock.method(globalThis, "fetch", async (url) => {
    const handler = queue.shift()
    assert.ok(handler, `Unexpected fetch call to ${url}`)
    return handler(String(url))
  })

  const resA = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resA.status, 200)
  const chunksA = parseDataChunks(await resA.text())
  assert.equal(fetchStub.mock.callCount(), 2)

  const step0Instr = parseSystemInstruction(fetchStub.mock.calls[0])
  assert.equal(step0Instr.assessBeforeWrapUp, false)
  assert.equal(step0Instr.selectedIssue, undefined)
  assert.ok(Array.isArray(step0Instr.eligibleCuratedGaps))
  assert.equal(step0Instr.eligibleCuratedGaps[0].id, "discovery:scope")

  const step1Instr = parseSystemInstruction(fetchStub.mock.calls[1])
  assert.equal(step1Instr.selectedIssue.id, "discovery:scope")
  assert.equal(step1Instr.eligibleCuratedGaps, undefined)

  const askedA = chunksA.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedA.length, 1)
  assert.equal(askedA[0].input.questions[0].question, inStreamQuestion)
  assert.deepEqual(askedA[0].input.questions[0].choices, inStreamChoices)

  // Scenario B: Text-only stream while curated gaps remain -> server drafts curated gap
  // and runs 1 bounded recovery generateText call (total 2 model calls).
  const recoveryQuestion = "מה נדרש כדי שהסטודיו יהיה מוכן לפתיחת ההרשמה?"
  queue.push(
    () => geminiSseResponse([{ text: "נמשיך לאפיון הפרויקט." }]),
    (url) => {
      assert.match(url, /:generateContent$/)
      return geminiJsonResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "discovery:scope",
              questions: [{ question: recoveryQuestion, choices: [] }],
            },
          },
        },
      ])
    }
  )

  const beforeB = fetchStub.mock.callCount()
  const resB = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resB.status, 200)
  const chunksB = parseDataChunks(await resB.text())
  assert.equal(fetchStub.mock.callCount() - beforeB, 2)

  const serverDraftedUpdate = chunksB.find(
    (p) =>
      p.type === "tool-input-available" &&
      p.toolName === "update_project_state" &&
      p.toolCallId.startsWith("discovery-local:")
  )
  assert.ok(serverDraftedUpdate)
  assert.equal(serverDraftedUpdate.input.issues[0].id, "discovery:scope")

  const askedB = chunksB.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedB.length, 1)
  assert.equal(askedB[0].input.issueId, "discovery:scope")
  assert.equal(askedB[0].input.questions[0].question, recoveryQuestion)

  // Verify structured privacy-safe diagnostics across both runs.
  const modelSelected = logs.find(
    (entry) =>
      entry.event === "discovery.question.selected" &&
      entry.details.source === "model"
  )
  assert.ok(modelSelected)
  assert.equal(modelSelected.details.isCurated, true)
  assert.equal(modelSelected.details.topic, "scope")
  assert.equal(modelSelected.details.choiceCount, 3)
  assert.equal(modelSelected.details.hasChoices, true)

  const serverGapLog = logs.find(
    (entry) =>
      entry.event === "discovery.state_update" &&
      entry.details.source === "server_curated_gap"
  )
  assert.ok(serverGapLog)
  assert.equal(serverGapLog.details.accepted, true)

  const recoverySelected = logs.find(
    (entry) =>
      entry.event === "discovery.question.selected" &&
      entry.details.source === "recovery_model"
  )
  assert.ok(recoverySelected)
  assert.equal(recoverySelected.details.choiceCount, 0)
  assert.equal(recoverySelected.details.hasChoices, false)

  for (const entry of logs) {
    assert.equal(entry.raw.includes(secretBrief), false)
    assert.equal(entry.raw.includes("כבשן חשמלי"), false)
    assert.equal(entry.raw.includes(inStreamQuestion), false)
    assert.equal(entry.raw.includes(recoveryQuestion), false)
    assert.equal(entry.raw.includes("הזמנת סדנאות"), false)
    assert.equal(entry.raw.includes("אתם עוזר האפיון"), false)
  }
})

test("rejected contextual proposals surface lastStateUpdateError, recover in-stream or fall back safely", async (t) => {
  const post = await loadChatRoute()
  setupGeminiKey(t)
  const logs = captureDebugLogs(t)

  const secretQuote = "תקלה ספציפית של ציטוט שלא קיים"
  const brief = "מתכננים מערכת לניהול חדר כושר."
  const intake = {
    id: "gym-1",
    role: "user",
    parts: [{ type: "text", text: brief }],
  }

  // Scenario A: Rejected proposal (invalid-evidence) -> Step 2 sees lastStateUpdateError ->
  // Step 2 submits valid proposal -> Step 3 asks contextual question (3 calls, 0 fallback).
  const queue = [
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [
                { id: "bad-ev", sourceIndex: 0, quote: secretQuote },
              ],
              items: [],
              issues: [
                {
                  id: "gym_membership_model",
                  topic: "gym_membership_model",
                  kind: "gap",
                  description: "איזה מודל מנויים ייתמך במערכת?",
                  evidenceIds: ["bad-ev"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-rej-1",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [{ id: "ok-ev", sourceIndex: 0, quote: brief }],
              items: [],
              issues: [
                {
                  id: "gym_membership_model",
                  topic: "gym_membership_model",
                  kind: "gap",
                  description: "אילו סוגי מנויים יוצעו למתאמנים?",
                  evidenceIds: ["ok-ev"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-rej-2",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "gym_membership_model",
              questions: [
                {
                  question: "אילו סוגי מנויים המערכת צריכה לתמוך?",
                  choices: ["מנוי חודשי", "כרטיסיית אימונים", "שניהם"],
                },
              ],
            },
          },
          thoughtSignature: "sig-rej-3",
        },
      ]),
  ]

  const fetchStub = t.mock.method(globalThis, "fetch", async () => {
    const handler = queue.shift()
    assert.ok(handler)
    return handler()
  })

  const resA = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resA.status, 200)
  const chunksA = parseDataChunks(await resA.text())
  assert.equal(fetchStub.mock.callCount(), 3)

  const step1Instr = parseSystemInstruction(fetchStub.mock.calls[1])
  assert.equal(step1Instr.lastStateUpdateError, "evidence_quote_not_found")
  const step2Instr = parseSystemInstruction(fetchStub.mock.calls[2])
  assert.equal(step2Instr.lastStateUpdateError, undefined)

  const askedA = chunksA.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedA.length, 1)
  assert.equal(askedA[0].input.issueId, "gym_membership_model")

  // Scenario B: Pre-existing open contextual issue already presented on step 0 +
  // unrecovered invalid proposal + text-only step -> skips recovery (2 calls total),
  // triggers fallback with reason "proposal_rejected_no_ask" and lastProposalRejectionReason.
  const start = replayProjectSession([intake])
  const existingIssue = {
    id: "custom_gym_access",
    topic: "custom_gym_access",
    kind: "gap",
    description: "הגדרת אופן בקרת הכניסה לחדר הכושר.",
    evidenceIds: [],
    dependsOnItemIds: [],
  }
  const existingProposal = {
    baseRevision: 0,
    evidence: [],
    items: [],
    issues: [existingIssue],
  }
  const history = [
    intake,
    {
      id: "turn-existing",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          state: "output-available",
          toolCallId: "discovery-local:existing",
          input: existingProposal,
          output: applyChatProposal(
            start,
            existingProposal,
            "discovery-local:existing"
          ),
        },
      ],
    },
  ]

  queue.push(
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 99,
              evidence: [],
              items: [],
              issues: [
                {
                  id: "stale_issue",
                  topic: "stale_issue",
                  kind: "gap",
                  description: "שאלה עם גרסה ישנה.",
                  evidenceIds: [],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-stale-1",
        },
      ]),
    () => geminiSseResponse([{ text: "לא הצלחתי לעדכן." }])
  )

  const beforeB = fetchStub.mock.callCount()
  const resB = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: history }),
    })
  )
  assert.equal(resB.status, 200)
  const chunksB = parseDataChunks(await resB.text())
  assert.equal(fetchStub.mock.callCount() - beforeB, 2)

  const askedB = chunksB.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedB.length, 1)
  assert.equal(askedB[0].input.issueId, existingIssue.id)
  assert.equal(
    askedB[0].input.questions[0].question,
    "מה צריך לקבוע לגבי הגדרת אופן בקרת הכניסה לחדר הכושר?"
  )

  const rejectionLog = logs.find(
    (entry) =>
      entry.event === "discovery.state_update" &&
      entry.details.accepted === false &&
      entry.details.reason === "evidence_quote_not_found"
  )
  assert.ok(rejectionLog)

  // Scenario C: Malformed update_project_state tool input triggers tool_input_error ->
  // next step surfaces lastStateUpdateError: "tool_input_error" -> recovers in-stream.
  const beforeC = fetchStub.mock.callCount()
  queue.push(
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: { invalidFieldOnly: true },
          },
          thoughtSignature: "sig-tie-1",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [{ id: "ev-tie", sourceIndex: 0, quote: brief }],
              items: [],
              issues: [
                {
                  id: "gym_billing_cycle",
                  topic: "gym_billing_cycle",
                  kind: "gap",
                  description: "איך יתבצע החיוב התקופתי?",
                  evidenceIds: ["ev-tie"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-tie-2",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "gym_billing_cycle",
              questions: [
                { question: "באיזה תדירות תרצו לחייב מנויים?", choices: [] },
              ],
            },
          },
          thoughtSignature: "sig-tie-3",
        },
      ])
  )
  const resC = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resC.status, 200)
  const chunksC = parseDataChunks(await resC.text())
  assert.equal(fetchStub.mock.callCount() - beforeC, 3)
  assert.equal(
    parseSystemInstruction(fetchStub.mock.calls[beforeC + 1]).lastStateUpdateError,
    "tool_input_error"
  )
  assert.ok(
    logs.some(
      (entry) =>
        entry.event === "discovery.state_update" &&
        entry.details.reason === "tool_input_error"
    )
  )
  const askedC = chunksC.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedC.length, 1)
  assert.equal(askedC[0].input.issueId, "gym_billing_cycle")

  const fallbackLog = logs.find(
    (entry) => entry.event === "discovery.question.fallback"
  )
  assert.ok(fallbackLog)
  assert.equal(fallbackLog.details.reason, "proposal_rejected_no_ask")
  assert.equal(fallbackLog.details.lastProposalRejectionReason, "stale-revision")
  assert.equal(fallbackLog.details.recoveryAttempted, false)
  assert.equal(fallbackLog.details.topic, "contextual")

  const selectedLog = logs.find(
    (entry) => entry.event === "discovery.question.selected"
  )
  assert.ok(selectedLog)
  assert.equal(selectedLog.details.topic, "contextual")

  for (const entry of logs) {
    assert.equal(entry.raw.includes(secretQuote), false)
    assert.equal(entry.raw.includes("custom_gym_access"), false)
    assert.equal(entry.raw.includes("gym_membership_model"), false)
  }
})

test("exhausted step budget, recovery failures, abort, and per-step ask_user retry behave deterministically", async (t) => {
  const post = await loadChatRoute()
  setupGeminiKey(t)
  const logs = captureDebugLogs(t)

  const brief = "פיתוח מערכת לניהול חוגים."
  const intake = {
    id: "classes-1",
    role: "user",
    parts: [{ type: "text", text: brief }],
  }

  // Scenario A: Exhausted 5-step budget where step 5 proposes an unpresented issue ->
  // single bounded recovery generateText runs and supplies the contextual question (6 calls total).
  const queue = [
    // Steps 1..4: rejected updates so the loop reaches step 5 (MAX_DISCOVERY_STEPS = 5).
    ...Array.from({ length: 4 }, (_, index) => () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: { baseRevision: 99, evidence: [], items: [], issues: [] },
          },
          thoughtSignature: `sig-step-${index}`,
        },
      ])
    ),
    // Step 5: valid proposal creating an unpresented contextual issue.
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [{ id: "ev-5", sourceIndex: 0, quote: brief }],
              items: [],
              issues: [
                {
                  id: "classes_attendance",
                  topic: "classes_attendance",
                  kind: "gap",
                  description: "מעקב נוכחות בחוגים.",
                  evidenceIds: ["ev-5"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-step-4",
        },
      ]),
    // Recovery generateText call:
    (url) => {
      assert.match(url, /:generateContent$/)
      return geminiJsonResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "classes_attendance",
              questions: [
                {
                  question: "איך המדריכים יסמנו נוכחות בכל שיעור?",
                  choices: [],
                },
              ],
            },
          },
        },
      ])
    },
  ]

  const fetchStub = t.mock.method(globalThis, "fetch", async (url) => {
    const handler = queue.shift()
    assert.ok(handler, `Unexpected fetch to ${url}`)
    return handler(String(url))
  })

  const resA = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resA.status, 200)
  const chunksA = parseDataChunks(await resA.text())
  assert.equal(fetchStub.mock.callCount(), 6)
  const askedA = chunksA.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedA.length, 1)
  assert.equal(
    askedA[0].input.questions[0].question,
    "איך המדריכים יסמנו נוכחות בכל שיעור?"
  )

  // Scenario B: Per-step stepAskCount allows valid ask_user after earlier step's tool-input-error.
  const beforeB = fetchStub.mock.callCount()
  queue.push(
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 0,
              evidence: [{ id: "ev-b", sourceIndex: 0, quote: brief }],
              items: [],
              issues: [
                {
                  id: "classes_waitlist",
                  topic: "classes_waitlist",
                  kind: "gap",
                  description: "ניהול רשימת המתנה.",
                  evidenceIds: ["ev-b"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-b1",
        },
      ]),
    // Step 2: malformed ask_user (only 2 choices -> triggers AI SDK tool-input-error).
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "classes_waitlist",
              questions: [
                {
                  question: "האם להפעיל רשימת המתנה אוטומטית?",
                  choices: ["כן", "לא"],
                },
              ],
            },
          },
          thoughtSignature: "sig-b2",
        },
      ]),
    // Step 3: valid ask_user after stepAskCount resets on start-step.
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "classes_waitlist",
              questions: [
                {
                  question: "איך תפעל רשימת ההמתנה כשמתפנה מקום?",
                  choices: ["שיבוץ אוטומטי", "הודעה ואישור ידני", "ללא המתנה"],
                },
              ],
            },
          },
          thoughtSignature: "sig-b3",
        },
      ])
  )
  const resB = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resB.status, 200)
  const chunksB = parseDataChunks(await resB.text())
  assert.equal(fetchStub.mock.callCount() - beforeB, 3)
  const askedB = chunksB.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedB.length, 1)
  assert.equal(
    askedB[0].input.questions[0].question,
    "איך תפעל רשימת ההמתנה כשמתפנה מקום?"
  )

  // Scenario C: Recovery returns ask_user for wrong issueId -> recovery_invalid_ask triggers contextual fallback.
  const beforeC = fetchStub.mock.callCount()
  queue.push(
    () => geminiSseResponse([{ text: "נמשיך." }]),
    () =>
      geminiJsonResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "wrong_issue_id",
              questions: [{ question: "שאלה לנושא אחר?", choices: [] }],
            },
          },
        },
      ])
  )
  const resC = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resC.status, 200)
  const chunksC = parseDataChunks(await resC.text())
  assert.equal(fetchStub.mock.callCount() - beforeC, 2)
  const askedC = chunksC.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(askedC.length, 1)
  assert.equal(askedC[0].input.issueId, "discovery:scope")

  const fallbackRecoveryLog = logs.find(
    (entry) =>
      entry.event === "discovery.question.fallback" &&
      entry.details.recoveryReason === "recovery_invalid_ask"
  )
  assert.ok(fallbackRecoveryLog)
  assert.equal(fallbackRecoveryLog.details.reason, "curated_gap_drafted")

  // Scenario C2: Recovery provider error -> recovery_failed triggers contextual fallback cleanly.
  const beforeC2 = fetchStub.mock.callCount()
  queue.push(
    () => geminiSseResponse([{ text: "נמשיך." }]),
    () => Response.json({ error: { message: "Recovery failure" } }, { status: 500 })
  )
  const resC2 = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resC2.status, 200)
  const chunksC2 = parseDataChunks(await resC2.text())
  assert.equal(fetchStub.mock.callCount() - beforeC2, 2)
  assert.equal(
    chunksC2.filter(
      (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
    ).length,
    1
  )
  assert.ok(
    logs.some(
      (entry) =>
        entry.event === "discovery.question.fallback" &&
        entry.details.recoveryReason === "recovery_failed"
    )
  )

  // Scenario D: Recovery when req.signal aborts during recovery -> exits cleanly without fallback.
  const abortController = new AbortController()
  const beforeD = fetchStub.mock.callCount()
  queue.push(
    () => {
      abortController.abort()
      return geminiSseResponse([{ text: "סיום חלקי." }])
    }
  )
  const resD = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      signal: abortController.signal,
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [intake] }),
    })
  )
  assert.equal(resD.status, 200)
  const chunksD = parseDataChunks(await resD.text())
  assert.equal(fetchStub.mock.callCount() - beforeD, 1)
  assert.equal(
    chunksD.some(
      (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
    ),
    false
  )
})

test("wrap-up gating, summaryRequested suppression, domain coverage, and multi-turn curated replay", async (t) => {
  const post = await loadChatRoute()
  setupGeminiKey(t)
  const logs = captureDebugLogs(t)

  const seenInstructions = []
  const seenBodies = []
  const queue = []
  const fetchStub = t.mock.method(globalThis, "fetch", async (_url, options) => {
    seenBodies.push(JSON.parse(options.body))
    seenInstructions.push(parseSystemInstruction({ arguments: [null, options] }))
    const handler = queue.shift()
    assert.ok(handler)
    return handler()
  })

  // 1) Empty register with remaining curated gaps -> assessBeforeWrapUp: false, eligibleCuratedGaps surfaced
  // across known (renovation), unfamiliar (generic), and mixed domains.
  for (const [text, expectedProfile, expectedFirstTopic] of [
    ["רוצים לבנות ביתן תצוגה נייד לתערוכה.", "generic", "scope"],
    ["אפליקציה לניהול כנס עובדים שנתי.", "mixed", "scope"],
    ["שיפוץ חדר אמבטיה בדירה.", "renovation", "renovation_scope"],
  ]) {
    seenInstructions.length = 0
    queue.push(
      () => geminiSseResponse([{ text: "שלב ראשון" }]),
      () =>
        geminiJsonResponse([
          {
            functionCall: {
              name: "ask_user",
              args: {
                issueId: `discovery:${expectedFirstTopic}`,
                questions: [
                  {
                    question: "מה ההיקף המרכזי לשלב הראשון?",
                    choices: [],
                  },
                ],
              },
            },
          },
        ])
    )
    const res = await post(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          model: GEMINI_MODEL.id,
          messages: [{ id: "u1", role: "user", parts: [{ type: "text", text }] }],
        }),
      })
    )
    assert.equal(res.status, 200)
    await res.text()
    assert.equal(seenInstructions[0].profile, expectedProfile)
    assert.equal(seenInstructions[0].assessBeforeWrapUp, false)
    assert.equal(
      seenInstructions[0].eligibleCuratedGaps[0].topic,
      expectedFirstTopic
    )
  }

  // 2) summaryRequested suppresses eligibleCuratedGaps and keeps assessBeforeWrapUp false.
  seenInstructions.length = 0
  queue.push(() => geminiSseResponse([{ text: "סיכום קצר של הפרויקט." }]))
  const summaryRes = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        model: GEMINI_MODEL.id,
        messages: [
          {
            id: "u1",
            role: "user",
            parts: [{ type: "text", text: "רוצים להקים אולפן פודקאסט." }],
          },
          {
            id: "u2",
            role: "user",
            parts: [{ type: "text", text: "אפשר סיכום?" }],
          },
        ],
      }),
    })
  )
  assert.equal(summaryRes.status, 200)
  await summaryRes.text()
  assert.equal(seenInstructions[0].summaryRequested, true)
  assert.equal(seenInstructions[0].assessBeforeWrapUp, false)
  assert.equal(seenInstructions[0].eligibleCuratedGaps, undefined)

  // 3) Human-confirmed curated items (even with empty evidenceIds) satisfy eligibleCuratedGaps
  // -> assessBeforeWrapUp becomes true in 1 model call.
  const genericIntake = {
    id: "p1",
    role: "user",
    parts: [{ type: "text", text: "פרויקט סדנת נגרות קהילתית." }],
  }
  const genericSession = replayProjectSession([genericIntake])
  const curatedTopics = ["scope", "acceptance", "budget", "schedule"]
  const itemProposal = {
    baseRevision: 0,
    evidence: [],
    items: curatedTopics.map((topic) => ({
      id: topic,
      label: topic,
      value: "אושר על ידי המשתמש",
      evidenceIds: [],
      dependsOnItemIds: [],
    })),
    issues: [],
  }
  const confirmDecisions = curatedTopics.map((topic, index) => ({
    afterOperationId: "tool:discovery-local:items",
    operation: {
      version: 1,
      projectId: "p1",
      baseRevision: 1 + index,
      id: `decision:confirm-${topic}`,
      type: "confirm",
      itemId: topic,
    },
  }))
  const allConfirmedHistory = [
    genericIntake,
    {
      id: "a1",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          state: "output-available",
          toolCallId: "discovery-local:items",
          input: itemProposal,
          output: applyChatProposal(
            genericSession,
            itemProposal,
            "discovery-local:items"
          ),
        },
      ],
    },
  ]

  seenInstructions.length = 0
  const beforeWrap = fetchStub.mock.callCount()
  queue.push(() => geminiSseResponse([{ text: "האפיון שלם." }]))
  const wrapRes = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        model: GEMINI_MODEL.id,
        messages: allConfirmedHistory,
        projectDecisions: confirmDecisions,
      }),
    })
  )
  assert.equal(wrapRes.status, 200)
  const wrapChunks = parseDataChunks(await wrapRes.text())
  assert.equal(fetchStub.mock.callCount() - beforeWrap, 1)
  assert.equal(seenInstructions[0].assessBeforeWrapUp, true)
  assert.equal(seenInstructions[0].eligibleCuratedGaps, undefined)
  assert.ok(wrapChunks.some((c) => c.delta?.includes("טרם ביררנו")))
  assert.ok(
    logs.some(
      (entry) =>
        entry.event === "discovery.wrap_up" &&
        entry.details.assessBeforeWrapUp === true
    )
  )

  // 4) Multi-turn replay consistency: Turn 1 server-drafts curated gap -> Turn 2 replays it
  // and passes stripped/converted history to Gemini with bounded call count.
  const turn1User = {
    id: "turn1-u",
    role: "user",
    parts: [{ type: "text", text: "רוצים לפתוח ספריית כלים שכונתית." }],
  }
  queue.push(
    () => geminiSseResponse([{ text: "פתיחה." }]),
    () =>
      geminiJsonResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "discovery:scope",
              questions: [
                {
                  question: "אילו סוגי כלים יושאלו בשלב הראשון?",
                  choices: [],
                },
              ],
            },
          },
        },
      ])
  )
  const turn1Res = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: [turn1User] }),
    })
  )
  assert.equal(turn1Res.status, 200)
  const turn1Chunks = parseDataChunks(await turn1Res.text())
  const localUpdate = turn1Chunks.find(
    (p) =>
      p.type === "tool-input-available" &&
      p.toolName === "update_project_state" &&
      p.toolCallId.startsWith("discovery-local:")
  )
  const localUpdateOut = turn1Chunks.find(
    (p) =>
      p.type === "tool-output-available" &&
      p.toolCallId === localUpdate.toolCallId
  )
  const localAsk = turn1Chunks.find(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )

  const turn2Messages = [
    turn1User,
    {
      id: "turn1-a",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          state: "output-available",
          toolCallId: localUpdate.toolCallId,
          input: localUpdate.input,
          output: localUpdateOut.output,
        },
        { type: "step-start" },
        {
          type: "tool-ask_user",
          state: "output-available",
          toolCallId: localAsk.toolCallId,
          input: localAsk.input,
          output: [
            {
              question: localAsk.input.questions[0].question,
              answer: "כלי עבודה ידניים וחשמליים לבית",
            },
          ],
        },
      ],
    },
  ]

  seenInstructions.length = 0
  seenBodies.length = 0
  const beforeTurn2 = fetchStub.mock.callCount()
  queue.push(
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 2,
              evidence: [],
              items: [],
              issues: [
                {
                  id: "discovery:acceptance",
                  topic: "acceptance",
                  kind: "gap",
                  description: "איך תדעו שהתוצאה עומדת בדרישות?",
                  evidenceIds: [],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-turn2-1",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "discovery:acceptance",
              questions: [
                {
                  question: "איך תמדדו שהספרייה עונה על צורכי התושבים?",
                  choices: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-turn2-2",
        },
      ])
  )

  const turn2Res = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: turn2Messages }),
    })
  )
  assert.equal(turn2Res.status, 200)
  const turn2Chunks = parseDataChunks(await turn2Res.text())
  assert.equal(fetchStub.mock.callCount() - beforeTurn2, 2)
  assert.equal(seenInstructions[0].baseRevision, 2)
  assert.equal(seenInstructions[0].issues[0].status, "answered")
  assert.equal(seenInstructions[0].eligibleCuratedGaps[0].topic, "acceptance")
  const turn2RequestBody = seenBodies[0]
  assert.equal(
    JSON.stringify(turn2RequestBody.contents).includes("update_project_state"),
    false
  )
  assert.equal(
    JSON.stringify(turn2RequestBody.contents).includes("כלי עבודה ידניים וחשמליים לבית"),
    true
  )
  const turn2Asked = turn2Chunks.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(turn2Asked.length, 1)
  assert.equal(turn2Asked[0].input.issueId, "discovery:acceptance")
})

test("POST /api/chat surfaces duplicate_item_id/duplicate_evidence_id and lastStateUpdateHint so model recovers in-stream cleanly", async (t) => {
  const post = await loadChatRoute()
  setupGeminiKey(t)
  const logs = captureDebugLogs(t)

  const secretBrief = "אנחנו מפתחים אפליקציה לניהול תורים במספרה."
  const secretAnswer = "הלקוחות קובעים לבד דרך קישור בנייד"
  const intake = {
    id: "turn2-dup-u1",
    role: "user",
    parts: [{ type: "text", text: secretBrief }],
  }
  const start = replayProjectSession([intake])
  const turn1Proposal = {
    baseRevision: 0,
    evidence: [{ id: "ev-initial", sourceIndex: 0, quote: "ניהול תורים במספרה" }],
    items: [],
    issues: [
      {
        id: "booking_flow",
        topic: "booking_flow",
        kind: "gap",
        description: "איך נקבעים תורים במספרה?",
        evidenceIds: ["ev-initial"],
        dependsOnItemIds: [],
      },
    ],
  }
  const turn1Question = "איך הלקוחות קובעים תור היום?"
  const history = [
    intake,
    {
      id: "turn2-dup-a1",
      role: "assistant",
      parts: [
        {
          type: "tool-update_project_state",
          state: "output-available",
          toolCallId: "discovery-local:seed",
          input: turn1Proposal,
          output: applyChatProposal(start, turn1Proposal, "discovery-local:seed"),
        },
        { type: "step-start" },
        {
          type: "tool-ask_user",
          state: "output-available",
          toolCallId: "discovery-local:ask-1",
          input: {
            issueId: "booking_flow",
            questions: [{ question: turn1Question, choices: [] }],
          },
          output: [{ question: turn1Question, answer: secretAnswer }],
        },
      ],
    },
  ]

  // Turn 2 Step 1 collides with existing issue ID "booking_flow" -> duplicate_item_id.
  // Turn 2 Step 2 sees lastStateUpdateError + lastStateUpdateHint, fixes IDs -> accepted.
  // Turn 2 Step 3 asks the newly proposed contextual issue -> 3 calls total, 0 fallback.
  const seenInstructions = []
  const queue = [
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 2,
              evidence: [
                { id: "ev-turn2", sourceIndex: 1, quote: secretAnswer },
              ],
              items: [
                {
                  id: "booking_flow",
                  label: "אופן קביעת תור",
                  value: secretAnswer,
                  evidenceIds: ["ev-turn2"],
                  dependsOnItemIds: [],
                },
              ],
              issues: [
                {
                  id: "barber_availability",
                  topic: "barber_availability",
                  kind: "gap",
                  description: "הגדרת שעות הפעילות של הספרים.",
                  evidenceIds: ["ev-turn2"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-dup-1",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "update_project_state",
            args: {
              baseRevision: 2,
              evidence: [
                { id: "ev-turn2-r2", sourceIndex: 1, quote: secretAnswer },
              ],
              items: [
                {
                  id: "booking_flow_mode",
                  label: "אופן קביעת תור",
                  value: secretAnswer,
                  evidenceIds: ["ev-turn2-r2"],
                  dependsOnItemIds: [],
                },
              ],
              issues: [
                {
                  id: "barber_availability",
                  topic: "barber_availability",
                  kind: "gap",
                  description: "הגדרת שעות הפעילות של הספרים.",
                  evidenceIds: ["ev-turn2-r2"],
                  dependsOnItemIds: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-dup-2",
        },
      ]),
    () =>
      geminiSseResponse([
        {
          functionCall: {
            name: "ask_user",
            args: {
              issueId: "barber_availability",
              questions: [
                {
                  question: "באילו ימים ושעות כל ספר זמין להזמנת תורים?",
                  choices: [],
                },
              ],
            },
          },
          thoughtSignature: "sig-dup-3",
        },
      ]),
  ]

  const fetchStub = t.mock.method(globalThis, "fetch", async (_url, options) => {
    seenInstructions.push(parseSystemInstruction({ arguments: [null, options] }))
    const handler = queue.shift()
    assert.ok(handler)
    return handler()
  })

  const res = await post(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ model: GEMINI_MODEL.id, messages: history }),
    })
  )
  assert.equal(res.status, 200)
  const chunks = parseDataChunks(await res.text())
  assert.equal(fetchStub.mock.callCount(), 3)

  // Step 1 failed -> Step 2 receives both lastStateUpdateError and static lastStateUpdateHint.
  assert.equal(seenInstructions[0].lastStateUpdateError, undefined)
  assert.equal(seenInstructions[0].lastStateUpdateHint, undefined)
  assert.equal(seenInstructions[1].lastStateUpdateError, "duplicate_item_id")
  assert.match(
    seenInstructions[1].lastStateUpdateHint,
    /items and issues share one ID namespace/
  )
  assert.equal(seenInstructions[1].lastStateUpdateHint.includes("booking_flow"), false)

  // Step 2 succeeded -> Step 3 clears both error and hint.
  assert.equal(seenInstructions[2].lastStateUpdateError, undefined)
  assert.equal(seenInstructions[2].lastStateUpdateHint, undefined)

  const asked = chunks.filter(
    (p) => p.type === "tool-input-available" && p.toolName === "ask_user"
  )
  assert.equal(asked.length, 1)
  assert.equal(asked[0].input.issueId, "barber_availability")

  // Verify privacy-safe diagnostics logged duplicate_item_id without leaking IDs or customer text.
  const dupLog = logs.find(
    (entry) =>
      entry.event === "discovery.state_update" &&
      entry.details.accepted === false &&
      entry.details.reason === "duplicate_item_id"
  )
  assert.ok(dupLog)
  for (const entry of logs) {
    assert.equal(entry.raw.includes("booking_flow"), false)
    assert.equal(entry.raw.includes("ev-initial"), false)
    assert.equal(entry.raw.includes("ev-turn2"), false)
    assert.equal(entry.raw.includes(secretBrief), false)
    assert.equal(entry.raw.includes(secretAnswer), false)
  }
})
