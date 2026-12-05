import assert from "node:assert/strict"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { buildCanonicalProjectBrief } from "../lib/project-brief.ts"
import {
  createProjectState,
  replayProjectSession,
} from "../lib/project-state.ts"
import {
  appDescription,
  appTranscript,
  renovationDescription,
  renovationTranscript,
} from "./fixtures/transcripts.ts"

test("canonical briefs render domain scope and preserve recorded uncertainty", () => {
  const renovation = buildCanonicalProjectBrief({
    state: replayProjectSession(renovationTranscript).state,
    profile: "renovation",
    description: renovationDescription,
  })
  const app = buildCanonicalProjectBrief({
    state: replayProjectSession(appTranscript).state,
    profile: "software",
    description: appDescription,
  })

  assert.match(renovation, /## היקף השיפוץ/)
  assert.match(renovation, /## מגבלות באתר/)
  assert.match(renovation, /אושר.*נישאר בדירה בזמן השיפוץ/)
  assert.match(renovation, /## מקורות[\s\S]*תשובה לשאלון/)
  assert.match(renovation, /renovation&#45;questionnaire.*תשובה 0/)
  assert.match(app, /## היקף התוכנה/)
  assert.doesNotMatch(app, /מגבלות באתר/)
  assert.match(app, /## קריטריוני קבלה\n\nטרם הוגדרו/)
  assert.match(app, /לא ידוע · פתוח.*לא ידוע כרגע/)
})

test("canonical briefs retain every pending issue and use stable evidence citations", () => {
  const links = { evidenceIds: ["source-b", "source-a"], dependsOnItemIds: [] }
  const issue = { ...links, topic: "acceptance", kind: "gap" }
  const state = {
    ...createProjectState("brief"),
    evidence: ["source-b", "source-a", "unused"].map((id) => ({
      id,
      type: "document-block",
      quote: "private excerpt",
      documentId: "spec",
      locator: "עמוד 2 | סעיף 3",
    })),
    items: [
      {
        ...links,
        id: "software_scope",
        label: "היקף",
        value: "טופס",
        status: "proposed",
      },
      {
        ...links,
        id: "budget",
        label: "תקציב",
        value: "בבדיקה",
        status: "proposed",
        evidenceIds: [],
      },
      {
        ...links,
        id: "linked",
        label: "בדיקה",
        value: "תרחיש קבלה",
        status: "confirmed",
      },
      {
        ...links,
        id: "old",
        label: "היקף",
        value: "ערך שבוטל",
        status: "invalidated",
      },
    ],
    issues: [
      { ...issue, id: "c", status: "deferred", description: "שאלה שנדחתה" },
      {
        ...issue,
        id: "b",
        status: "open",
        kind: "conflict",
        description: "נתונים סותרים",
      },
      {
        ...issue,
        id: "a",
        status: "unknown",
        description: "מה נדרש לבדוק?",
        dependsOnItemIds: ["linked"],
      },
    ],
  }
  const input = { state, profile: "software" }
  const markdown = buildCanonicalProjectBrief(input)
  assert.equal(buildCanonicalProjectBrief(input), markdown)
  assert.equal(
    buildCanonicalProjectBrief({
      ...input,
      state: {
        ...state,
        issues: [...state.issues].reverse(),
        evidence: [...state.evidence].reverse(),
      },
    }),
    markdown
  )
  assert.match(
    markdown,
    /## היקף התוכנה[\s\S]*`software_scope`.*ממתין לאישור/
  )
  assert.match(markdown, /## קריטריוני קבלה[\s\S]*\| `a` \| לא ידוע \|/)
  const criteria = markdown.split("## קריטריוני קבלה\n")[1].split("\n## ")[0]
  assert.match(criteria, /\| `linked` \| אושר \|/)
  assert.match(markdown, /## מגבלות\n\n[^#]*\| `budget` \| הנחה ללא מקור/)
  assert.match(
    markdown,
    /## סוגיות פתוחות ונדחות[\s\S]*\| `a` \| לא ידוע \|[\s\S]*\| `b` \| פתוח \|.*סתירה[\s\S]*\| `c` \| נדחה להמשך \|/
  )
  assert.match(markdown, /`source-a`, `source-b`/)
  assert.match(markdown, /spec &#47; עמוד 2 &#124; סעיף 3/)
  assert.doesNotMatch(markdown, /private|unused|ערך שבוטל/)
})

test("canonical Markdown renders mixed-language input as literal text in one cell", () => {
  const input =
    "עברית | English\r\n# כותרת <img src=x> ![alt](https://example.com/a) www.example.com a@example.com"
  const markdown = buildCanonicalProjectBrief({
    state: {
      ...createProjectState("literal"),
      items: [
        {
          id: "requirement",
          label: "דרישה",
          value: input,
          status: "confirmed",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
      ],
    },
    profile: "generic",
    description: input,
  })
  const html = renderToStaticMarkup(
    createElement(Markdown, { remarkPlugins: [remarkGfm] }, markdown)
  )
  assert.equal((html.match(/<td>/g) ?? []).length, 4)
  assert.match(html, /עברית \| English # כותרת &lt;img src=x&gt;/)
  assert.doesNotMatch(html, /<(?:a|img|h3)\b/)
})
