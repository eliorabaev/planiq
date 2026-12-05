import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { buildProjectBrief } from "../lib/project-brief.ts"
import { readProjectState, replayProjectSession } from "../lib/project-state.ts"
import {
  appDescription,
  appTranscript,
  renovationDescription,
  renovationTranscript,
  unsupportedOverwrite,
} from "./fixtures/transcripts.ts"

const confirmedOccupancy = {
  key: "occupancy",
  label: "מגורים בזמן העבודות",
  value: "נישאר בדירה בזמן השיפוץ",
  status: "confirmed",
  sourceMessageId: "renovation-questionnaire",
}

test("questionnaire continuation confirms the exact answer with its source", () => {
  assert.deepEqual(readProjectState(renovationTranscript).fields, [
    confirmedOccupancy,
  ])
})

test("an unsupported update cannot overwrite confirmed evidence during retry replay", () => {
  const fullTranscript = [...renovationTranscript, unsupportedOverwrite]
  const retainedPrefix = renovationTranscript.slice(0, 2)
  const retriedContinuation = structuredClone(fullTranscript.slice(2))

  for (const transcript of [
    fullTranscript,
    [...retainedPrefix, ...retriedContinuation],
  ]) {
    const session = replayProjectSession(transcript)
    const attemptedUpdate = transcript.at(-1).parts[0]

    assert.deepEqual(session.updates.get(attemptedUpdate), { fields: [] })
    assert.deepEqual([...session.fields.values()], [confirmedOccupancy])
  }
})

test("renovation brief exports the confirmed questionnaire answer", () => {
  const markdown = buildProjectBrief({
    description: renovationDescription,
    ...readProjectState(renovationTranscript),
  })

  assert.equal(
    markdown,
    readFileSync(new URL("./fixtures/renovation.md", import.meta.url), "utf8")
  )
})

test("app brief exports both a recorded unknown and an unanswered question", () => {
  const pending = appTranscript
    .at(-1)
    .parts.find(
      (part) =>
        part.type === "tool-ask_user" && part.state === "input-available"
    )
  assert.ok(pending)

  const markdown = buildProjectBrief({
    description: appDescription,
    ...readProjectState(appTranscript),
    openQuestions: pending.input.questions.map(({ question }) => question),
  })

  assert.equal(
    markdown,
    readFileSync(new URL("./fixtures/app.md", import.meta.url), "utf8")
  )
})
