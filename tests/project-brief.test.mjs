import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { GEMINI_MODEL } from "../lib/models.ts"
import {
  buildCanonicalProjectBrief,
  buildCanonicalProjectBriefArtifact,
  projectBriefFacts,
} from "../lib/project-brief.ts"
import {
  applyDiscoveryTurn,
  createProjectState,
  replayProjectSession,
} from "../lib/project-state.ts"
import {
  appDescription,
  appTranscript,
  renovationDescription,
  renovationTranscript,
} from "./fixtures/transcripts.ts"

const barbershopDescription = "אני רוצה לפתח אפליקציה לקביעת תורים לעסק שלי."

const qaEvidence = (id, toolCallId, quote) => ({
  id,
  type: "questionnaire-answer",
  messageId: "MflPQe2kfUlmyc1u",
  toolCallId,
  answerIndex: 0,
  start: 0,
  end: quote.length,
  quote,
})

function buildBarbershopFixtureState() {
  return {
    ...createProjectState("BPeSCXg9zM9WSrbc"),
    revision: 12,
    evidence: [
      {
        id: "ev0",
        type: "user-text",
        messageId: "BPeSCXg9zM9WSrbc",
        partIndex: 0,
        start: 0,
        end: barbershopDescription.length,
        quote: barbershopDescription,
      },
      qaEvidence(
        "ev1",
        "discovery-local:05c84531-a992-42c2-b3a8-b1e27394b908",
        "להזמין תורים לעסק שלי, אני ספר"
      ),
      qaEvidence(
        "answer:1",
        "discovery-local:05c84531-a992-42c2-b3a8-b1e27394b908",
        "להזמין תורים לעסק שלי, אני ספר"
      ),
      qaEvidence(
        "answer:3",
        "discovery-local:b8329b41-d931-4874-afd2-ac3b2bce967e",
        "לא רלוונטי"
      ),
      qaEvidence(
        "answer:5",
        "discovery-local:6359d39b-c922-4628-8b91-58e6a5895b4f",
        "יהיו לי לפחות 6 לקוחות קבועים שמשתמשים באפליקציה בתוך חודש מההשקה"
      ),
      qaEvidence(
        "answer:7",
        "discovery-local:cc55d4e0-0408-406e-a882-8dd4025f12c9",
        "ליומן גוגל שלי"
      ),
      qaEvidence(
        "answer:9",
        "discovery-local:1d46b5e9-5b66-4bcf-ae4e-58ea678cf045",
        "5000 שקלים"
      ),
      qaEvidence(
        "answer:11",
        "discovery-local:4ebcdfd8-fbc7-4ffe-aa4b-f005f31f4f61",
        "סוף ינואר 2027"
      ),
    ],
    items: [
      {
        id: "core_purpose",
        label: "מטרת הליבה",
        value: "פיתוח אפליקציה לקביעת תורים לעסק",
        status: "proposed",
        evidenceIds: ["ev0"],
        dependsOnItemIds: [],
      },
      {
        id: "barbershop_scheduling",
        label: "סוג העסק והשירות",
        value: "אפליקציה לקביעת תורים למספרה (עסק של ספר)",
        status: "proposed",
        evidenceIds: ["ev1"],
        dependsOnItemIds: [],
      },
    ],
    issues: [
      {
        id: "software_scope",
        topic: "software_scope",
        kind: "gap",
        description:
          "נדרש לאפיין את סוג העסק והפעולה המרכזית הנדרשת באפליקציה בגרסה הראשונה.",
        status: "answered",
        evidenceIds: ["ev0", "answer:1"],
        dependsOnItemIds: [],
        answer: {
          value: "להזמין תורים לעסק שלי, אני ספר",
          evidenceIds: ["answer:1"],
        },
      },
      {
        id: "barbershop_availability",
        topic: "barbershop_availability",
        kind: "gap",
        description:
          "הוחלט על אפליקציה לקביעת תורים למספרה, כעת נדרש להגדיר איך תנוהל הזמינות של הספר לתורים.",
        status: "not_applicable",
        evidenceIds: ["ev1", "answer:3"],
        dependsOnItemIds: [],
      },
      {
        id: "discovery:acceptance",
        topic: "acceptance",
        kind: "gap",
        description: "איך תדעו שהתוצאה עומדת בדרישות?",
        status: "answered",
        evidenceIds: ["answer:5"],
        dependsOnItemIds: [],
        answer: {
          value:
            "יהיו לי לפחות 6 לקוחות קבועים שמשתמשים באפליקציה בתוך חודש מההשקה",
          evidenceIds: ["answer:5"],
        },
      },
      {
        id: "discovery:integrations",
        topic: "integrations",
        kind: "gap",
        description: "לאילו מערכות או מקורות נתונים צריך להתחבר?",
        status: "answered",
        evidenceIds: ["answer:7"],
        dependsOnItemIds: [],
        answer: { value: "ליומן גוגל שלי", evidenceIds: ["answer:7"] },
      },
      {
        id: "discovery:budget",
        topic: "budget",
        kind: "gap",
        description: "מה מסגרת התקציב לפרויקט?",
        status: "answered",
        evidenceIds: ["answer:9"],
        dependsOnItemIds: [],
        answer: { value: "5000 שקלים", evidenceIds: ["answer:9"] },
      },
      {
        id: "discovery:schedule",
        topic: "schedule",
        kind: "gap",
        description: "מה מועד היעד לפרויקט?",
        status: "answered",
        evidenceIds: ["answer:11"],
        dependsOnItemIds: [],
        answer: { value: "סוף ינואר 2027", evidenceIds: ["answer:11"] },
      },
    ],
  }
}

function buildCommunityEventFixtureState() {
  const description =
    "אנו מתכננים כנס שנתי קהילתי לחדשנות בחינוך עם הרצאות וסדנאות."
  return {
    description,
    state: {
      ...createProjectState("event-proj-1"),
      revision: 6,
      evidence: [
        {
          id: "ev-event-0",
          type: "user-text",
          messageId: "msg-event-0",
          partIndex: 0,
          start: 0,
          end: description.length,
          quote: description,
        },
      ],
      items: [
        {
          id: "catering_proposal",
          label: "כיבוד לאירוע",
          value: "ארוחת בוקר קלה וכיבוד בהפסקות",
          status: "proposed",
          evidenceIds: ["ev-event-0"],
          dependsOnItemIds: [],
        },
      ],
      issues: [
        {
          id: "discovery:event_scope",
          topic: "event_scope",
          kind: "gap",
          description: "למי מיועד האירוע וכמה משתתפים צפויים?",
          status: "answered",
          evidenceIds: [],
          dependsOnItemIds: [],
          answer: { value: "מורים ומנהלי בתי ספר, כ-180 איש", evidenceIds: [] },
        },
        {
          id: "discovery:venue",
          topic: "venue",
          kind: "gap",
          description: "אילו דרישות יש מהמקום שבו יתקיים האירוע?",
          status: "deferred",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
        {
          id: "discovery:budget",
          topic: "budget",
          kind: "gap",
          description: "מה מסגרת התקציב לפרויקט?",
          status: "unknown",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
        {
          id: "discovery:schedule",
          topic: "schedule",
          kind: "gap",
          description: "מה מועד היעד לפרויקט?",
          status: "answered",
          evidenceIds: [],
          dependsOnItemIds: [],
          answer: { value: "יוני 2027", evidenceIds: [] },
        },
        {
          id: "live_streaming",
          topic: "live_streaming",
          kind: "gap",
          description: "האם נדרש שידור חי מקוון למשתתפים מרחוק?",
          status: "not_applicable",
          evidenceIds: [],
          dependsOnItemIds: [],
        },
      ],
    },
  }
}

async function loadWorkspaceModule(relativePath) {
  const root = new URL("../", import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/tools")
        return nextResolve(new URL("tools/index.ts", root).href, context)
      if (specifier.startsWith("@/"))
        return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context)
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
    return await import(relativePath)
  } finally {
    hooks.deregister()
  }
}

test("canonical briefs render domain scope, preserve uncertainty, and keep traceability internal", () => {
  const renovation = buildCanonicalProjectBriefArtifact({
    state: replayProjectSession(renovationTranscript).state,
    profile: "renovation",
    description: renovationDescription,
  })
  const app = buildCanonicalProjectBriefArtifact({
    state: replayProjectSession(appTranscript).state,
    profile: "software",
    description: appDescription,
  })

  assert.match(renovation.markdown, /## רקע ומטרת הפרויקט/)
  assert.match(renovation.markdown, /## היקף השיפוץ/)
  assert.match(renovation.markdown, /## תנאי עבודה ומגבלות באתר/)
  assert.match(renovation.markdown, /נישאר בדירה בזמן השיפוץ/)
  assert.doesNotMatch(
    renovation.markdown,
    /## מקורות|renovation-questionnaire|renovation&#45;|legacy:/
  )
  assert.ok(
    renovation.traceability.some((entry) =>
      entry.evidenceIds.some((id) => id.includes("occupancy"))
    )
  )

  assert.match(app.markdown, /## היקף המערכת בגרסה הראשונה/)
  assert.doesNotMatch(app.markdown, /מגבלות באתר/)
  assert.match(app.markdown, /## קריטריוני קבלה\n\nטרם הוגדרו/)
  assert.match(app.markdown, /טרם ידוע.*לא ידוע כרגע/)
  assert.match(app.markdown, /הערת שלמות/)
})

test("canonical briefs retain every pending issue deterministically without leaking internal metadata", () => {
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
      { ...links, id: "software_scope", label: "היקף", value: "טופס", status: "proposed" },
      { ...links, id: "budget", label: "תקציב", value: "בבדיקה", status: "proposed", evidenceIds: [] },
      { ...links, id: "linked", label: "בדיקה", value: "תרחיש קבלה", status: "confirmed" },
      { ...links, id: "old", label: "היקף", value: "ערך שבוטל", status: "invalidated" },
    ],
    issues: [
      { ...issue, id: "c", status: "deferred", description: "שאלה שנדחתה" },
      { ...issue, id: "b", status: "open", kind: "conflict", description: "נתונים סותרים" },
      { ...issue, id: "a", status: "unknown", description: "מה נדרש לבדוק?", dependsOnItemIds: ["linked"] },
    ],
  }
  const input = { state, profile: "software" }
  const artifact = buildCanonicalProjectBriefArtifact(input)
  const md = artifact.markdown

  assert.equal(buildCanonicalProjectBrief(input), md)
  assert.equal(
    buildCanonicalProjectBrief({
      ...input,
      state: {
        ...state,
        issues: [...state.issues].reverse(),
        evidence: [...state.evidence].reverse(),
      },
    }),
    md
  )
  assert.match(md, /## קריטריוני קבלה[\s\S]*AC-01.*תרחיש קבלה/)
  assert.match(
    md,
    /## הצעות והנחות הממתינות לאישור[\s\S]*PROP-01 \(הנחה ללא תימוכין ישירים — ממתינה לאישור\):\*\* תקציב: בבדיקה[\s\S]*PROP-02 \(ממתין לאישור\):\*\* היקף: טופס/
  )
  assert.match(
    md,
    /## החלטות פתוחות ונושאים לבירור[\s\S]*\| DEC-01 \| טרם ידוע \|[\s\S]*\| DEC-02 \| סתירה הדורשת הכרעה \|[\s\S]*\| DEC-03 \| נדחה להמשך \|/
  )
  assert.doesNotMatch(
    md,
    /`software_scope`|`linked`|`source-a`|`source-b`|private|unused|ערך שבוטל|## מקורות/
  )
  assert.deepEqual(
    artifact.traceability.find(({ humanId }) => humanId === "AC-01")?.evidenceIds,
    ["source-a", "source-b"]
  )
})

test("barbershop regression fixture produces a clean Hebrew spec without internal metadata or invented rules", () => {
  const artifact = buildCanonicalProjectBriefArtifact({
    state: buildBarbershopFixtureState(),
    profile: "software",
    description: barbershopDescription,
  })
  const md = artifact.markdown

  assert.match(md, /## רקע ומטרת הפרויקט/)
  assert.match(md, /## יעדים עסקיים ומדדי הצלחה[\s\S]*6 לקוחות קבועים/)
  assert.match(md, /## היקף המערכת בגרסה הראשונה[\s\S]*ספר/)
  assert.match(md, /## אינטגרציות ומערכות חיצוניות[\s\S]*ליומן גוגל שלי/)
  assert.match(md, /## אילוצים ומגבלות[\s\S]*5000 שקלים[\s\S]*סוף ינואר 2027/)
  assert.match(md, /## קריטריוני קבלה[\s\S]*טרם הוגדרו קריטריוני קבלה פונקציונליים/)
  assert.match(md, /## הצעות והנחות הממתינות לאישור[\s\S]*PROP-01[\s\S]*PROP-02/)
  assert.match(md, /## נושאים שסומנו כלא רלוונטיים[\s\S]*זמינות של הספר/)
  assert.match(md, /הערת שלמות/)
  assert.doesNotMatch(
    md,
    /core_purpose|software_scope|barbershop_scheduling|barbershop_availability|discovery:|ev0|ev1|answer:|MflPQe2kfUlmyc1u|BPeSCXg9zM9WSrbc|discovery-local|שאלה ·|## מקורות|&#\d+;/
  )
  assert.ok(
    artifact.traceability.some(
      (entry) =>
        entry.status === "proposed" &&
        entry.sourceRefs.some((ref) => ref.kind === "item" && ref.id === "core_purpose")
    )
  )
  assert.ok(
    artifact.traceability.some(
      (entry) =>
        entry.status === "not_applicable" &&
        entry.sourceRefs.some(
          (ref) => ref.kind === "issue" && ref.id === "barbershop_availability"
        )
    )
  )
})

test("AI synthesis enforces authority, blocks fabricated numbers and metadata leaks, and preserves omitted decisions", async () => {
  const { validateAndBuildSynthesizedBrief } = await loadWorkspaceModule(
    "../lib/brief-synthesis.ts"
  )
  const input = {
    state: buildBarbershopFixtureState(),
    profile: "software",
    description: barbershopDescription,
  }
  const projection = projectBriefFacts(input)
  const keyFor = (kind, id) =>
    projection.facts.find(
      ({ sourceRef }) =>
        sourceRef.kind === kind && ("id" in sourceRef ? sourceRef.id === id : true)
    )?.key

  const groundedDraft = {
    title: "אפיון אפליקציה לקביעת תורים למספרה",
    completenessNote:
      "האפיון חלקי וטרם כולל פירוט מלא של זרימת קביעת התור וקריטריוני קבלה פונקציונליים.",
    backgroundParagraphs: [
      {
        text: "הפרויקט עוסק בפיתוח אפליקציה לקביעת תורים עבור מספרה (עסק של ספר).",
        sourceKeys: ["D0", keyFor("issue", "software_scope")],
      },
    ],
    sections: [
      {
        kind: "objectives",
        title: "יעדים עסקיים ומדדי הצלחה",
        layout: "list",
        items: [
          {
            text: "הגעה ללפחות 6 לקוחות קבועים המשתמשים באפליקציה בתוך חודש מההשקה.",
            sourceKeys: [keyFor("issue", "discovery:acceptance")],
          },
        ],
      },
      {
        kind: "scope",
        title: "היקף המערכת בגרסה הראשונה",
        layout: "list",
        items: [
          {
            label: "פעולה מרכזית",
            text: "הזמנת תורים למספרה.",
            sourceKeys: [keyFor("issue", "software_scope")],
          },
        ],
      },
      {
        kind: "integrations",
        title: "אינטגרציות ומערכות חיצוניות",
        layout: "list",
        items: [
          {
            label: "יומן Google",
            text: "חיבור ליומן Google Calendar של בעל המספרה.",
            sourceKeys: [keyFor("issue", "discovery:integrations")],
          },
        ],
      },
      {
        kind: "constraints",
        title: "אילוצי תקציב ולוחות זמנים",
        layout: "table",
        items: [
          { label: "מסגרת תקציב", text: "5,000 שקלים", sourceKeys: [keyFor("issue", "discovery:budget")] },
          { label: "מועד יעד", text: "סוף ינואר 2027", sourceKeys: [keyFor("issue", "discovery:schedule")] },
        ],
      },
    ],
    acceptanceStatus: "not_defined",
    acceptanceEmptyNotice:
      "טרם הוגדרו קריטריוני קבלה פונקציונליים. מדד ההצלחה העסקי מופיע בסעיף היעדים.",
    unconfirmedProposals: [
      {
        text: "הצעה למטרת הליבה: פיתוח אפליקציה לקביעת תורים לעסק.",
        sourceKeys: [keyFor("item", "core_purpose")],
      },
    ],
    unresolvedDecisions: [],
    notApplicableDecisions: [],
  }

  // Omitted proposal (barbershop_scheduling) and omitted N/A issue (barbershop_availability) are preserved automatically.
  const valid = validateAndBuildSynthesizedBrief(groundedDraft, input, projection)
  assert.equal(valid.ok, true)
  assert.equal(valid.artifact.mode, "ai")
  assert.match(valid.artifact.markdown, /^# אפיון אפליקציה לקביעת תורים למספרה\n/)
  assert.match(valid.artifact.markdown, /Google Calendar/)
  assert.match(valid.artifact.markdown, /5,000 שקלים/)
  assert.match(valid.artifact.markdown, /PROP-01[\s\S]*PROP-02/)
  assert.match(valid.artifact.markdown, /נושאים שסומנו כלא רלוונטיים[\s\S]*זמינות של הספר/)
  assert.doesNotMatch(valid.artifact.markdown, /D0|I1|Q1|discovery:|answer:|ev0/)

  // Completeness note mentioning an excluded topic falls back to contradiction-free note.
  const contradictoryNote = structuredClone(groundedDraft)
  contradictoryNote.completenessNote =
    "חסר פירוט לגבי ניהול הזמינות של הספר לתורים."
  contradictoryNote.notApplicableDecisions = [
    {
      topicTitle: "ניהול הזמינות של הספר לתורים",
      text: "ניהול הזמינות של הספר לתורים הוחרג מהיקף הגרסה.",
      sourceKeys: [keyFor("issue", "barbershop_availability")],
    },
  ]
  const resolved = validateAndBuildSynthesizedBrief(
    contradictoryNote,
    input,
    projection
  )
  assert.equal(resolved.ok, true)
  assert.doesNotMatch(
    resolved.artifact.markdown.split("## נושאים שסומנו כלא רלוונטיים")[0],
    /זמינות של הספר/
  )

  // Reject promoting a proposed item into a confirmed section.
  const promoted = structuredClone(groundedDraft)
  promoted.sections[1].items.push({
    text: "אפליקציה למספרה",
    sourceKeys: [keyFor("item", "barbershop_scheduling")],
  })
  assert.equal(validateAndBuildSynthesizedBrief(promoted, input, projection).ok, false)

  // Reject fabricated numbers absent from cited sources.
  const fabricatedNumber = structuredClone(groundedDraft)
  fabricatedNumber.sections[1].items[0].text = "הזמנת תורים כולל ביטול עד 24 שעות מראש."
  assert.equal(validateAndBuildSynthesizedBrief(fabricatedNumber, input, projection).ok, false)

  // Reject leaked internal source handle in prose.
  const leaked = structuredClone(groundedDraft)
  leaked.backgroundParagraphs[0].text = "לפי D0 מדובר באפליקציה למספרה."
  assert.equal(validateAndBuildSynthesizedBrief(leaked, input, projection).ok, false)
})

test("S1 replay gives synthesis and fallback the same active facts and keeps prior raw answers out", async (t) => {
  const { synthesizeProjectBrief } = await loadWorkspaceModule(
    "../lib/brief-synthesis.ts"
  )
  const description = "אנחנו מרפאה קטנה וצריכים מערכת לקביעת תורים."
  const booking = "המטופלים צריכים להיות מסוגלים לקבוע תור בעצמם באינטרנט"
  const sms = "אנחנו רוצים לשלוח תזכורות ב-SMS"
  const whatsapp = "תזכורות בוואטסאפ בלבד"
  const update = `עוד לא החלטתי. עדכון: במקום SMS אנחנו רוצים ${whatsapp}.`
  const messages = [
    {
      id: "clinic",
      role: "user",
      parts: [{ type: "text", text: description }],
    },
  ]

  function record(data, answer) {
    const session = replayProjectSession(messages)
    const id = `clinic-turn-${messages.length}`
    const input = {
      facts: [],
      changes: [],
      ambiguities: [],
      unresolvedDecisions: [],
      nextQuestion: null,
      ...data,
    }
    const { accepted, operationId, focusIssueId, question } =
      applyDiscoveryTurn(session, input, id)
    assert.equal(accepted, true)
    const parts = [
      {
        type: "tool-update_project_state",
        toolCallId: id,
        state: "output-available",
        input,
        output: { accepted, operationId },
      },
    ]
    if (question)
      parts.push({
        type: "tool-ask_user",
        toolCallId: `${id}-ask`,
        state: "output-available",
        input: { issueId: focusIssueId, questions: [question] },
        output: [{ question: question.question, answer }],
      })
    messages.push({ id: `${id}-message`, role: "assistant", parts })
  }

  record(
    {
      nextQuestion: {
        topic: "booking-channel",
        topicLabel: "ערוץ קביעת תורים",
        question: "איך יקבעו המטופלים תורים?",
        choices: [],
      },
    },
    `${booking}. ${sms}.`
  )
  record(
    {
      facts: [
        {
          label: "קביעה עצמאית",
          value: booking,
          quote: booking,
          kind: "stated",
        },
        {
          label: "שליחת תזכורות ב-SMS",
          value: sms,
          quote: sms,
          kind: "stated",
        },
      ],
      nextQuestion: {
        topic: "reminder-automation",
        topicLabel: "אופן שליחת תזכורות",
        question: "האם לשלוח תזכורות ב-SMS באופן אוטומטי?",
        choices: [],
      },
    },
    update
  )
  const smsId = replayProjectSession(messages).state.items.find(
    ({ value }) => value === sms
  ).id
  record({
    changes: [
      {
        itemId: smsId,
        value: whatsapp,
        label: "שליחת תזכורות ב-SMS",
        quote: update,
        priorQuote: "SMS",
      },
    ],
  })
  const session = replayProjectSession(messages)
  const bookingId = session.state.items.find(
    ({ value }) => value === booking
  ).id
  const decisions = [
    {
      afterOperationId: session.lastToolOperationId,
      operation: {
        version: 1,
        projectId: "clinic",
        id: "decision:confirm-booking",
        baseRevision: session.state.revision,
        type: "confirm",
        itemId: bookingId,
      },
    },
  ]
  const { state, validDecisions } = replayProjectSession(messages, decisions)
  assert.equal(validDecisions, true)
  const bookingIssue = state.issues.find(
    ({ topic }) => topic === "booking-channel"
  )
  assert.equal(bookingIssue.status, "answered")
  assert.equal(bookingIssue.answer, undefined)
  assert.equal(
    state.issues.find(({ topic }) => topic === "reminder-automation").status,
    "unknown"
  )
  assert.ok(state.evidence.some(({ quote }) => quote.includes(sms)))

  // A saved journal from before the fix may still have the raw answer field.
  const storedState = {
    ...state,
    issues: state.issues.map((issue) =>
      issue === bookingIssue
        ? {
            ...issue,
            answer: {
              value: `${booking}. ${sms}.`,
              evidenceIds: issue.evidenceIds,
            },
          }
        : issue
    ),
  }
  const input = { state: storedState, profile: "generic", description }
  const { facts } = projectBriefFacts(input)
  assert.equal(facts.find(({ key }) => key === "D0").authority, "context")
  assert.deepEqual(
    facts
      .filter(({ authority }) => authority === "confirmed")
      .map(({ text }) => text),
    [booking]
  )
  assert.equal(facts.find(({ text }) => text === whatsapp).basis, "stated")
  assert.doesNotMatch(JSON.stringify(facts), /SMS|עוד לא החלטתי/)

  const fetchStub = t.mock.method(
    globalThis,
    "fetch",
    async (_url, options) => {
      assert.doesNotMatch(options.body, /SMS|עוד לא החלטתי/)
      return Response.json({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  text: JSON.stringify({
                    title: "אפיון תורים למרפאה",
                    backgroundParagraphs: [],
                    sections: [],
                    acceptanceStatus: "not_defined",
                    unconfirmedProposals: [],
                    unresolvedDecisions: [],
                    notApplicableDecisions: [],
                  }),
                },
              ],
            },
            finishReason: "STOP",
          },
        ],
      })
    }
  )
  const synthesized = await synthesizeProjectBrief({
    input,
    apiKey: "offline-test-key",
  })
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.equal(synthesized.mode, "ai")
  assert.equal(synthesized.fallback, false)
  assert.ok(synthesized.traceability.some(({ status }) => status === "context"))
  for (const markdown of [
    synthesized.markdown,
    buildCanonicalProjectBrief(input),
  ]) {
    assert.match(markdown, /לקבוע תור בעצמם באינטרנט/)
    assert.match(markdown, /תזכורות בוואטסאפ בלבד/)
    assert.match(markdown, /אופן שליחת תזכורות/)
    assert.doesNotMatch(markdown, /SMS|עוד לא החלטתי/)
  }
})

test("non-software event project adapts sections and respects deferred, unknown, and N/A decisions", () => {
  const { description, state } = buildCommunityEventFixtureState()
  const md = buildCanonicalProjectBrief({ state, profile: "event", description })

  assert.match(md, /## היקף האירוע[\s\S]*180 איש/)
  assert.match(md, /## אילוצים ומגבלות[\s\S]*יוני 2027/)
  assert.match(md, /## הצעות והנחות הממתינות לאישור[\s\S]*כיבוד לאירוע/)
  assert.match(md, /## החלטות פתוחות ונושאים לבירור[\s\S]*טרם ידוע[\s\S]*נדחה להמשך/)
  assert.match(md, /## נושאים שסומנו כלא רלוונטיים[\s\S]*שידור חי מקוון/)
  assert.doesNotMatch(md, /היקף המערכת|אינטגרציות|discovery:|ev-event/)
})

test("POST /api/brief enforces Gemini model guard, runs one bounded call, and falls back cleanly", async (t) => {
  const { POST: post } = await loadWorkspaceModule("../app/api/brief/route.ts")
  const env = { NODE_ENV: process.env.NODE_ENV, GEMINI_API_KEY: process.env.GEMINI_API_KEY }
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })

  const fetchStub = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "Provider failure" } }, { status: 500 })
  )

  const req = (model) =>
    new Request("http://localhost/api/brief", {
      method: "POST",
      body: JSON.stringify({ model, messages: renovationTranscript }),
    })

  assert.equal((await post(req("openai/gpt-5.6-terra"))).status, 400)
  assert.equal(fetchStub.mock.callCount(), 0)

  process.env.GEMINI_API_KEY = " "
  const noKey = await (await post(req(GEMINI_MODEL.id))).json()
  assert.equal(noKey.mode, "deterministic")
  assert.equal(noKey.fallback, true)
  assert.equal(noKey.fallbackReason, "missing_api_key")
  assert.equal(fetchStub.mock.callCount(), 0)

  process.env.GEMINI_API_KEY = "offline-test-key"
  const failed = await (await post(req(GEMINI_MODEL.id))).json()
  assert.equal(failed.mode, "deterministic")
  assert.equal(failed.fallback, true)
  assert.equal(failed.fallbackReason, "provider_error")
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.match(
    String(fetchStub.mock.calls[0].arguments[0]),
    new RegExp(`${GEMINI_MODEL.id}:generateContent`)
  )

  fetchStub.mock.mockImplementationOnce(async () =>
    Response.json({
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                text: JSON.stringify({
                  title: "אפיון שיפוץ מטבח בדירה קיימת",
                  completenessNote: "האפיון חלקי וטרם כולל קריטריוני קבלה.",
                  backgroundParagraphs: [
                    { text: "הפרויקט עוסק בשיפוץ מטבח בדירה קיימת.", sourceKeys: ["D0"] },
                  ],
                  sections: [
                    {
                      kind: "domain",
                      title: "תנאי עבודה בדירה",
                      layout: "list",
                      items: [
                        {
                          label: "מגורים בזמן השיפוץ",
                          text: "הדיירים ימשיכו להתגורר בדירה במהלך השיפוץ.",
                          sourceKeys: ["I1"],
                        },
                      ],
                    },
                  ],
                  acceptanceStatus: "not_defined",
                  acceptanceEmptyNotice: "טרם הוגדרו קריטריוני קבלה.",
                  unconfirmedProposals: [],
                  unresolvedDecisions: [],
                  notApplicableDecisions: [],
                }),
              },
            ],
          },
          finishReason: "STOP",
        },
      ],
    })
  )
  const okBody = await (await post(req(GEMINI_MODEL.id))).json()
  assert.equal(okBody.mode, "ai")
  assert.equal(okBody.fallback, false)
  assert.match(okBody.markdown, /הדיירים ימשיכו להתגורר בדירה במהלך השיפוץ/)
  assert.doesNotMatch(okBody.markdown, /D0|I1|legacy:|## מקורות/)
})

test("brief rejection logs distinguish citation failures without logging client or model text", async (t) => {
  const { synthesizeProjectBrief } = await loadWorkspaceModule("../lib/brief-synthesis.ts")
  const previous = process.env.PLANIQ_DEBUG_LOGS
  process.env.PLANIQ_DEBUG_LOGS = "1"
  t.after(() => {
    if (previous === undefined) delete process.env.PLANIQ_DEBUG_LOGS
    else process.env.PLANIQ_DEBUG_LOGS = previous
  })
  const info = t.mock.method(console, "info", () => {})
  const warn = t.mock.method(console, "warn", () => {})
  const input = {
    state: buildBarbershopFixtureState(),
    profile: "software",
    description: "private-opening-sentinel",
  }
  const proposalKey = projectBriefFacts(input).facts.find(({ authority }) => authority === "proposed").key
  const keys = [proposalKey, "private-key"]
  const fetchStub = t.mock.method(globalThis, "fetch", async () => Response.json({
    candidates: [{
      content: { role: "model", parts: [{ text: JSON.stringify({
        title: "מסמך",
        backgroundParagraphs: [],
        sections: [{
          kind: "requirements", title: "דרישות", layout: "list",
          items: [{ text: "private-draft-sentinel", sourceKeys: [keys.shift()] }],
        }],
        acceptanceStatus: "not_defined",
        unconfirmedProposals: [],
        unresolvedDecisions: [],
        notApplicableDecisions: [],
      }) }] },
      finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 10, totalTokenCount: 100 },
  }))
  for (const trigger of ["open_review", "regenerate"]) {
    const result = await synthesizeProjectBrief({ input, apiKey: "offline-key-sentinel", trigger })
    assert.equal(result.fallbackReason, "authority_violation")
  }
  assert.equal(fetchStub.mock.callCount(), 2)
  assert.equal(info.mock.callCount(), 2)
  assert.equal(warn.mock.callCount(), 2)
  const parseLog = (call) => {
    const [line] = call.arguments
    assert.doesNotMatch(line, /private-|offline-key-sentinel/)
    return JSON.parse(line.slice(line.indexOf("{")))
  }
  const started = info.mock.calls.map(parseLog)
  const failed = warn.mock.calls.map(parseLog)
  assert.deepEqual(failed.map(({ requestId }) => requestId), started.map(({ requestId }) => requestId))
  assert.notEqual(failed[0].requestId, failed[1].requestId)
  assert.deepEqual(failed.map(({ trigger }) => trigger), ["open_review", "regenerate"])
  assert.deepEqual(failed[0].diagnostic, {
    part: "section", section: 1, kind: "requirements", entry: 1,
    violation: "disallowed_authority", allowedAuthorities: ["confirmed", "stated"],
    unknownKeyCount: 0, cited: [{ key: proposalKey, authority: "proposed" }],
  })
  assert.equal(failed[0].inputTokens, 90)
  assert.equal(failed[1].diagnostic.violation, "unknown_source_key")
  assert.equal(failed[1].diagnostic.unknownKeyCount, 1)
  assert.deepEqual(failed[1].diagnostic.cited, [])
})

test("canonical Markdown renders mixed-language input safely without HTML injection or broken tables", () => {
  const input =
    "עברית | English\r\n# כותרת <img src=x> ![alt](https://example.com/a) www.example.com a@example.com"
  const markdown = buildCanonicalProjectBrief({
    state: {
      ...createProjectState("literal"),
      items: [
        {
          id: "budget",
          label: "תקציב",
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
  assert.equal((html.match(/<td>/g) ?? []).length, 2)
  assert.match(html, /עברית \| English # כותרת &lt;img src=x&gt;/)
  assert.doesNotMatch(html, /<(?:a|img|h3)\b/)
})
