import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

import { GEMINI_MODEL, getChatModels, isModelAllowed } from "../lib/models.ts"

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

test("production chat fails closed without a key and sends only direct Gemini requests", async (t) => {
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
  let post
  try {
    ;({ POST: post } = await import("../app/api/chat/route.ts"))
  } finally {
    hooks.deregister()
  }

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
