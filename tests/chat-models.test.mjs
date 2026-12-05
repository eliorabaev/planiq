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
