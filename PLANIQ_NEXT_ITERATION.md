# PlanIQ — Next Iteration: Depth Before Breadth

**Product direction and implementation brief | December 2026**  
**Audience:** Project team and coding agents (Codex, Cursor, Claude Code).  
**Repository:** [eliorabaev/planiq](https://github.com/eliorabaev/planiq)  
**Reviewed snapshot:** `main`, commit `a21afd0c8eb8da7a44e010d07f14a7d7791fe233`.  
**Companions:** `PROJECT_BRIEF.md`, `DESIGN_GUIDELINES.md`, `DESIGN_IMPLEMENTATION_PLAN.md`, and `AGENTS.md`.

> Build a better project discovery experience, not a bigger project management application. PlanIQ should behave like a thoughtful project analyst who knows what to clarify next and produces a concise, credible, domain-appropriate project requirements brief.

## 1. Product direction

PlanIQ's academic question remains: **How can AI help us understand the client?** The lecturer's reported feedback was to build a lightweight MVP that guides users effectively in Hebrew. The next iteration should demonstrate this human–AI interaction, rather than turn the project into a general chatbot or a full project execution platform.

The user enters a project in free text, answers intelligent clarification questions, sees a professional specification take shape, and can return later to continue. The human owns the decisions. The AI identifies uncertainty, suggests alternatives and organizes the information; it does not invent agreements.

Three core capabilities, in priority order:

1. **Adaptive discovery:** the AI asks questions that matter for this particular project, not a generic questionnaire.
2. **Living specification:** a professionally structured, evidence-backed document with actionable open questions and a simple human review workflow.
3. **Project history:** save and resume the entire discovery session, including the specification and unanswered questions.

The design goal is to make those three features feel exceptionally polished. Do not add Gantt charts, dashboards, team collaboration, task boards, integrations, autonomous research agents or a template marketplace. These dilute the academic demonstration.

### What success feels like

A user says, “אני רוצה לשפץ דירה לפני כניסה,” and PlanIQ immediately recognizes renovation-specific uncertainties: occupied versus vacant property, scope of work, existing conditions, budget boundaries, professional approvals, and the handover standard. It does not ask about login flows or API integrations. As the conversation progresses, requirements appear in appropriate sections. The user can see what is missing, why it matters and what to do next. If they leave, their project is waiting when they return.

## 2. Current implementation — repository audit

This is a source-code review, not an executed browser test. The following observations come from the reviewed commit, not from assumptions about the original shadcn template.

| Existing area | What is already implemented | Opportunity |
|---|---|---|
| `components/project-entry.tsx`, `components/chat.tsx` | Project entry, streaming conversation, interactive questions, responsive project summary, opening the draft | Keep the entry and conversation; make discovery structured and resumable |
| `lib/discovery-prompt.ts` | Hebrew-first guidance; one focused question; domain inference, gap detection, contradiction handling, explicit vs inferred details | Good foundation, but no explicit coverage plan or target document structure to drive questions |
| `tools/ask_user.ts` | Interactive questions with exactly three choices per question, with free-text answers supported | Enforce one question per turn in schema/logic, not only prompt; use choices when meaningful |
| `lib/project-state.ts`, `tools/update_project_state.ts` | Zod-validated updates; replay state from messages; four statuses; protects confirmed fields from unsupported changes | Flat arbitrary key/value fields; evidence is exact whole-answer matching from the most recent answer(s); one answer may contain multiple facts, so useful paraphrases remain proposals or duplicate text appears |
| `lib/project-brief.ts` | Deterministic Markdown renderer | Groups fields by status, rather than by document topic; no domain-specific sections, requirement IDs, acceptance criteria or persistent question register |
| `components/project-summary.tsx` | Live list of fields and count of recorded open items | Group by topic; distinguish unasked, partially defined, and unresolved information; show next action |
| `components/project-review.tsx` | Markdown preview/edit, approval, copy and download; detects stale source | Draft and approval are component-local; refreshing the source can replace user edits; approval does not currently imply complete discovery (keep this distinction) |
| `components/new-chat-button.tsx`, `components/site-header.tsx`, `app/page.tsx` | New project via root navigation, single chat screen | No persistent project list or restore flow found in the reviewed files/tree |
| `app/api/chat/route.ts`, `lib/models.ts` | `streamText`, server-side `createGoogle`, Gemini option, model allowlist, Zod/AI SDK message validation, step/token limits, abort handling | Keep existing provider integration and guardrails. Add domain/state instructions, payload/turn limits and a public-demo abuse protection mechanism |
| `app/layout.tsx`, `DESIGN_GUIDELINES.md` | Hebrew HTML direction, RTL provider, Heebo, existing brand system | Preserve existing identity; do not redesign the product |

Useful implementation detail: `replayProjectSession` rebuilds state by replaying user messages and tool calls; `buildProjectBrief` renders the resulting fields. Preserve deterministic, replayable updates as a strength. The current summary counts only recorded open fields, so absence of an open item does not establish completeness. `getDiscoveryTools` exposes the discovery tools to the model, while other template tools exist but are not enabled in that discovery call. Do not accidentally re-enable unrelated GitHub lookup or general web search.

Source links: [discovery prompt](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/lib/discovery-prompt.ts), [state](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/lib/project-state.ts), [brief builder](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/lib/project-brief.ts), [chat](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/components/chat.tsx), [review](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/components/project-review.tsx), [route](https://github.com/eliorabaev/planiq/blob/a21afd0c8eb8da7a44e010d07f14a7d7791fe233/app/api/chat/route.ts).

## 3. What a professional PlanIQ specification should be

There is no single universal requirements document. Use a **lean project definition / requirements brief** as the common foundation and adapt the content to the domain. For product development, use a PRD-inspired brief; for building projects, an early client/owner requirements brief inspired by Owner's Project Requirements (OPR); for organizational change, a business/process requirements brief. Do not claim standards compliance or replace a licensed professional's work.

This direction combines PMI's scope definition principles [1], Atlassian's PRD and living project poster [2–3], NASA's quality checklist [4], and WBDG's owner requirements guidance [5]. The templates below are original, deliberately simplified adaptations for PlanIQ, not official copies.

### 3.1 Common document structure

The output should read like a document prepared for a kickoff or review meeting, not a transcript or a dump of database fields. Target roughly 2–4 printable pages for a typical small project, not a strict limit. Use a short overview, compact sections, and one or two useful tables. For larger projects, prioritize core requirements and list follow-up decisions rather than truncate real information.

| Section | Purpose |
|---|---|
| Document header | Project title, domain, document type, revision, last updated, status (draft/reviewed), human approver only if provided |
| 01. Context and objectives | Problem, business/client need, desired outcome; measurable success criteria where supplied |
| 02. Scope and deliverables | Included work, explicit exclusions, expected outputs, boundaries |
| 03. Stakeholders and users | Who needs the outcome, who decides, who will accept the result; only known roles |
| 04. Domain requirements | Prioritized, individually referenceable requirements grouped into relevant subtopics |
| 05. Constraints and dependencies | Budget, schedule, resources, external dependencies, approvals; mark unknowns |
| 06. Risks, assumptions and unresolved decisions | Distinguish known risks from suggested risks; record assumptions explicitly |
| 07. Open questions and next steps | Actionable decisions still needed, impact, optional owner/due date if supplied, link to related section/requirement |

Do not force seven long sections onto every project. Merge or omit irrelevant optional sections; keep core gaps visible. Never silently omit an important unknown. Use section labels naturally in Hebrew.

### 3.2 Requirement quality

A requirement should describe a specific need or outcome, preferably one per item, with a stable ID, clear status and a way to verify it. Keep a distinction between requirements, objectives, deliverables, implementation ideas, constraints, and assumptions. An arbitrary solution chosen by the AI is not a requirement. [4]

A compact requirements table:

| ID | Requirement | Priority | Acceptance / verification | Status |
|---|---|---|---|---|
| R-01 | User-confirmed need, rewritten clearly | Must / Should / Could / TBD | Observable condition if known; otherwise TBD | Confirmed / Proposed |

- Priority is user-confirmed or explicitly a suggestion; default to unknown rather than inventing importance.
- Verification criteria may be proposed, but must not be represented as agreed. Keep their status and evidence separate if different from the underlying requirement.
- IDs stay stable through revisions. Use references rather than duplicating the same fact across sections.
- Support N/A only when explicitly stated by the user or when the domain template excludes a topic; do not present model-inferred N/A as a client decision.
- Do not invent numeric targets, budgets, technical constraints, due dates, regulatory facts, identities or approval roles.

### 3.3 Domain profiles: common core + focused modules

Profiles are curated starting points for the model, not hard-coded sequences of questions. The model selects the most appropriate profile or a general fallback, then adds or removes relevant coverage topics. User can correct the inferred domain. Use free-text input: no mandatory category selector.

| Profile | Additional document sections / discovery topics | Example high-value questions |
|---|---|---|
| Software / app / digital product (PRD-inspired) | User groups and scenarios; main flows; feature requirements; quality/accessibility/privacy; integrations and data; release boundaries | Who uses the app and what must they accomplish? What should happen in an exceptional case? What data is sensitive? |
| Construction / renovation (owner brief inspired by OPR) | Site and existing conditions; intended use and occupants; space/function needs; finish/quality expectations; permits and professional reviews; operational constraints; handover | Is this new construction or renovation? Will the site be occupied? Which areas are included? What is the agreed handover condition? |
| Organizational / process improvement | Current process and baseline; target workflow; roles and handoffs; policies; adoption/training; performance measures | Where does the current process break down? Who hands work to whom? How would improvement be measured? |
| Event / service delivery | Audience; capacity and format; venue/vendor dependencies; accessibility/logistics; contingency and service expectations | How many people are expected? What must the venue provide? What happens if a critical vendor cancels? |
| General / unfamiliar / mixed domain | Problem, beneficiaries, outputs, boundaries, constraints, acceptance, risk and external dependencies; dynamically add a small number of relevant topics | What will be delivered? Who needs to approve it? Which decision most affects the scope? |

Do not build a separate prompt, component or database for each industry. Implement one shared engine with small profile definitions and bounded AI-generated extensions. Construction questions are for requirements discovery, not engineering advice or permit determinations. If specialist verification is required, record it as an open action.

### 3.4 Example: actual output style (Hebrew)

The following is a fictional illustrative session. The sample facts are assumed to have been explicitly supplied by that fictional user; none are defaults or claims about real projects.

```markdown
# שיפוץ דירה לקראת כניסה
מסמך דרישות לקוח | שיפוץ מגורים | גרסה 0.2 | טיוטה לבדיקה

## 01. רקע ומטרות
התאמת הדירה למגורי המשפחה לפני המעבר, תוך שיפור המטבח והרחצה.
מועד יעד וקריטריוני מסירה מדידים עדיין דורשים בירור.

## 02. תכולת הפרויקט
- כלול: שיפוץ המטבח וחדר הרחצה המרכזי.
- לא כלול: שינויים בחדרי השינה, לפי החלטת הלקוח.
- תוצרים: מטבח וחדר רחצה לאחר שיפוץ, מוכנים לשימוש.

## 03. דרישות עיקריות
| מזהה | דרישה | עדיפות | תנאי קבלה | מצב |
|---|---|---|---|---|
| R-01 | החלפת ארונות המטבח תוך שמירה על מיקום הכיור | חובה | מיקום הכיור נשמר; פירוט הגמר טרם נקבע | אושר |
| R-02 | חידוש חדר הרחצה המרכזי | טרם נקבעה | נדרש להגדיר את היקף החידוש ותנאי המסירה | בבירור |

## 04. מגבלות ותלויות
- תקציב מקסימלי: טרם נקבע.
- מועד כניסה: טרם נקבע.
- צורך בבדיקת אנשי מקצוע: לבירור בהתאם לעבודות שייבחרו.

## 05. שאלות פתוחות
| מזהה | שאלה | למה חשוב לברר | מצב |
|---|---|---|---|
| Q-01 | מה התקציב המרבי לשיפוץ? | משפיע על היקף העבודה והבחירות | פתוחה |
| Q-02 | מתי חייבת הדירה להיות מוכנה? | משפיע על תכנון העבודה | פתוחה |
| Q-03 | האם השיפוץ כולל החלפת תשתיות בחדר הרחצה? | משפיע על היקף, עלות ובדיקות מקצועיות | פתוחה |

## 06. החלטה להמשך
יש להשלים תקציב, מועד והיקף עבודות לפני סגירת התכולה.
המסמך אינו מפרט הנדסי או אישור לביצוע עבודות.
```

For an app project, the same document would instead contain user journeys, functional requirements, data/privacy, interfaces and acceptance conditions. The purpose is not to reuse construction questions with different labels.

## 4. Adaptive discovery: design the conversation backwards from the document

The document is the target; the conversation is the means of reaching it. Treat each turn as an opportunity to reduce a specific information gap. Draw on neutral interviewing and flexible discussion guides [6], rather than a rigid sequence of forms.

### 4.1 Turn lifecycle

```mermaid
flowchart TD
    A[Initial Hebrew project description] --> B[Infer domain and choose a profile]
    B --> C[Create relevant coverage topics]
    C --> D[Read existing state and latest answer]
    D --> E[Extract evidence-backed facts and conflicts]
    E --> F[Update requirements and question register]
    F --> G{Enough to review or user requests draft?}
    G -->|No| H[Ask highest-value unresolved question]
    H --> D
    G -->|Yes| I[Render structured draft with remaining gaps]
    I --> J[Human reviews or continues discovery]
    J -->|Continue| D
```

1. Understand the domain and what the project intends to accomplish. Ask for clarification only if the domain ambiguity changes the appropriate questions.
2. Initialize a bounded coverage plan with common topics and relevant domain modules. Treat new coverage topics as potential gaps, not evidence of client requirements.
3. Extract information from each answer. A single natural-language response may resolve several topics.
4. Check for contradictions, incomplete statements, unclear terms, or unverifiable requirements. Update the state before asking again.
5. Select one useful question. Prefer decisions that unblock multiple sections or substantially change scope, feasibility or acceptance.
6. Briefly explain the relevance when useful, then ask in natural Hebrew. If the user is unsure, provide neutral options or let them defer.
7. Offer to review the document when essential topics are addressed or explicitly deferred. Allow a draft at any time, with missing information clearly indicated.

### 4.2 Priority policy (not a fake AI confidence score)

Rank open questions by impact on scope, safety/feasibility, dependencies, and ability to resolve other questions. Then consider whether the user is likely to know the answer and whether the topic has already been deferred. High impact questions first; small aesthetic details later, unless the project specifically depends on them.

A simple deterministic priority band (`blocking`, `important`, `later`) with a short human-readable rationale is sufficient. Model suggestions are inputs to this policy, not numerical certainty estimates. Do not claim a measured reduction in Shannon entropy. This illustrates uncertainty reduction qualitatively, in line with the course.

Examples of better questioning:

| Weak | Better |
|---|---|
| מה התקציב? (immediately, for every project) | כדי להבין את היקף השיפוץ: האם מדובר בכל הדירה או רק בחלקים מסוימים? |
| האם האפליקציה צריכה AI? | מה הפעולה המרכזית שהמשתמש צריך להצליח לבצע באפליקציה? |
| האם אתם רוצים פתרון מתקדם ומהיר? | מה נחשב זמן המתנה סביר מבחינתכם? |
| הבנתי, מה עוד? | ציינתם שהמעבר בעוד חודש, אבל מועד המסירה טרם נקבע. האם הדירה חייבת להיות מוכנה לפני המעבר? |

### 4.3 Conversational UX

- Ask one question at a time. Keep explanations to one or two sentences; no repetitive congratulations or long generic introductions.
- Use the existing `ask_user` UI only when there are three genuinely distinct choices. Preserve free text and a skip/unknown option outside the choices where needed. Do not create fake choices just to satisfy the existing schema; consider allowing 2–4 choices in a backward-compatible later change.
- Do not ask the same question in both text and questionnaire. Enforce one tool question per turn through validation, not just the system prompt. Allow legacy persisted multi-question parts during migration.
- Do not repeat answered questions unless a later contradiction or an explicitly requested change makes it necessary.
- Handle “I don't know,” “not relevant,” and “later” differently. Unknown/deferred questions remain visible; explicitly irrelevant topics are excluded; no dead-end.
- Optional inline “למה זה חשוב?” explanation, generated as a short rationale linked to the question. Avoid exposing hidden model reasoning or a chain-of-thought panel.
- A user can click an open question to resume it, edit a fact, or request a draft at any point. Keep these as contextual actions within the current flow, not separate modules.

### 4.4 System prompt direction

Extend `lib/discovery-prompt.ts`, do not discard its Hebrew, source-awareness and user-control rules. Provide the model with the active profile, relevant topics, latest validated state, unresolved conflicts, deferred items, and stable IDs. Keep the instruction separate from untrusted user-provided content.

Suggested addition (Hebrew runtime behavior):

```text
המטרה שלכם היא להכין מסמך דרישות מקצועי וקצר המתאים לתחום הפרויקט.
השתמשו בתוכנית הכיסוי ובמצב הפרויקט המעודכן, לא ברשימת שאלות קבועה.
זהו את הפער המשמעותי ביותר, והסבירו בקצרה למה חשוב לברר אותו אם זה מועיל.
שאלו שאלה אחת ניטרלית וממוקדת. אל תשאלו שוב על מידע שכבר אושר.
אם תשובה מכילה כמה פרטים, רשמו כל פרט בנפרד וקשרו אותו למקור.
אל תהפכו פרשנות, הצעה או ניחוש לדרישה מאושרת. בקשו אישור כשצריך.
אם המשתמש לא יודע, רשמו שאלה פתוחה עם הסבר קצר ודלגו לנושא חשוב אחר.
במקרה של סתירה הציגו את שתי הגרסאות ובקשו הכרעה.
אפשרו יצירת טיוטה בכל שלב; אל תטענו שהמסמך שלם אם נותרו פערים חשובים.
המשתמש קובע מה נכון ומה מאושר, ולא המודל.
```

This is a proposed prompt policy, not a tested final prompt. Use several sample Hebrew transcripts as regression cases, and refine the prompt based on failures.

## 5. Make project state the backbone

Avoid relying on the model's conversational memory or generating the entire document from scratch after every answer. The current typed tool/replay approach is a good basis. Extend it into a canonical, versioned project state, then derive the live summary and document from that state.

### 5.1 Proposed logical model

The following is a conceptual TypeScript shape, not drop-in code. Adapt the existing Zod schemas and tool contracts with a backwards-compatible migration.

```ts
type EvidenceRef = {
  messageId: string;
  toolCallId?: string; // questionnaire answer when applicable
  excerpt: string;    // exact user-provided text; validated against the source
};

type FactStatus = 'confirmed' | 'proposed' | 'open' | 'not_applicable';
type QuestionStatus = 'unasked' | 'asked' | 'answered' | 'deferred' | 'not_applicable';

type ProjectState = {
  schemaVersion: number;
  revision: number;
  domain: { profileId: string; label: string; confirmed: boolean };
  facts: Array<{
    id: string;
    topicId: string;
    label: string;
    value: string;
    status: FactStatus;
    evidence: EvidenceRef[];
  }>;
  requirements: Array<{
    id: string;
    topicId: string;
    statement: string;
    status: 'confirmed' | 'proposed' | 'open';
    priority: 'must' | 'should' | 'could' | 'unknown';
    acceptanceCriteria: Array<{ text: string; status: 'confirmed' | 'proposed'; evidence: EvidenceRef[] }>;
    evidence: EvidenceRef[];
    relatedFactIds: string[];
  }>;
  questions: Array<{
    id: string;
    topicId: string;
    question: string;
    rationale: string;
    priority: 'blocking' | 'important' | 'later';
    status: QuestionStatus;
    relatedRequirementIds: string[];
    answerRefs: EvidenceRef[];
    owner?: string;
    dueDate?: string;
  }>;
};
```

Keep topic IDs stable and independent of display labels. Define common topics in code; permit bounded, validated domain-specific topics. A topic can have multiple requirements. Derive topic status from actual evidence and open questions, not from a percentage the model invents. Keep the original free-text description and transcript intact.

### 5.2 Evidence and updates

- Extend `update_project_state` to accept small atomic patches: add/update facts, requirements, questions, or links. Use stable application-issued IDs or a server-side mapping to prevent duplicates. Validate lengths, enums, references, IDs and cross-field consistency with Zod. Reject invalid patches without corrupting the previous state.
- Validate evidence snippets against actual user messages or recorded questionnaire answers, including the relevant `toolCallId`. Do not accept arbitrary model-supplied message IDs or client-supplied approval flags as proof of factual truth. Exact quotation establishes provenance, not semantic entailment. An extracted statement that goes beyond the quotation remains proposed until explicit human confirmation. Support a simple confirm/correct action for proposed summaries.
- Preserve previously confirmed statements when the model offers unsupported updates. When the user explicitly changes a confirmed fact, record the newer evidence, reopen related conflicts and mark affected acceptance criteria as needing review. Do not silently erase the old conversation.
- Separate coverage gaps from factual statements. Automatically create a question for missing essential topics; never fabricate a placeholder requirement and mark it confirmed. Resolve a question only when its answer actually addresses the gap. A deferred answer remains visible without blocking other questions.
- Treat tool calls as proposals to apply. The application controls the transitions. Maintain deterministic replay from validated messages/tool inputs, or a canonical event log if explicit review actions become separate events. Do not keep two independently editable copies of the same structured project state.
- Make replay safe for repeated tool calls and retries. Use stable operation IDs (e.g., message ID + tool call ID) to avoid duplicate mutations. Revalidate older messages with a compatible schema; do not silently discard sessions after schema upgrades.

Google's Gemini structured-output support and AI SDK tools are useful for predictable schema-conforming data [7]. Schema validity does not guarantee factual correctness. No separate model training or vector database is needed for this MVP. Retain the existing Gemini integration and server-only `GEMINI_API_KEY`; verify exact API signatures against installed AI SDK and Next.js versions before changing code.

### 5.3 Completion and readiness

Use a small explicit coverage checklist, derived from the selected profile plus context. A topic is `not started`, `in clarification`, `defined`, or `not applicable/deferred` as appropriate. Unknowns are not successful completion. Show a count such as `3 נושאים פתוחים` only when the count includes actual outstanding tracked questions; optionally show critical questions separately. Avoid percentages, confidence gauges or claims of exhaustive discovery. If a progress number is shown, label it as topic coverage, not requirement accuracy.

The user should be able to review an incomplete draft. Separate **human-reviewed revision** from **readiness to proceed**. For example, `הטיוטה נבדקה — 2 שאלות קריטיות פתוחות`. A user acknowledging the draft does not automatically resolve its questions or establish external stakeholder approval.

## 6. Living document and open-question register

### 6.1 UI direction

Keep the current two-column conversation and summary layout. On desktop, the conversation is the primary workspace and the existing side panel becomes the live document outline, with topic headings, concise values and readable status labels. On mobile, retain the collapsible summary and make the document accessible through the existing review action.

The side panel should show:

- Project title, domain and a concise description.
- A compact outline of relevant document sections; expand a section to inspect its requirements, not the entire transcript.
- A prominent but restrained `שאלות פתוחות` group, with the top one or two blocking questions and an expandable list for the rest. Selecting a question returns it to the conversation, not a separate form workflow.
- A single clear action: `פתיחת מסמך האפיון`. If incomplete, use `פתיחת טיוטה` rather than implying that the specification is final.

The document itself should resemble an editorial report. Use numbered headings, paper-like surfaces, aligned typography, compact tables, readable paragraph widths, and a revision/status line. Preserve Heebo, RTL, warm canvas `#F0E9DE`, black ink and red `#D90000` accents as defined in the existing design guidelines; use accessible darker red for small text. No redesign, excessive cards, gradients, rainbow statuses or giant KPI widgets. Use existing illustrations only where useful; do not let them compete with the document.

### 6.2 Render and edit safely

Refactor `lib/project-brief.ts` into a pure renderer from canonical structured state plus metadata. Render Markdown deterministically with stable section ordering, correct escaping for table cells and text, and well-defined fallbacks. Enable GFM tables in the existing preview (the package is already present); use responsive overflow for wide tables and appropriate RTL alignment. Do not generate raw executable HTML from model outputs.

Keep the current Markdown editing experience rather than adding a complex rich-text editor. Persist the edited draft separately from generated state with its `sourceRevision`. When the conversation changes, show that the generated source is newer. Offer a preview of the new generated draft and let the user explicitly replace it, or keep their edited draft as a separate older revision. Never silently overwrite manual edits. For the MVP, no automatic merge is required. If the user wants a manual edit to affect future questions, capture it through an explicit confirmed state correction, not automatic parsing of arbitrary Markdown.

Approval is tied to the exact reviewed document revision and invalidated when that revision is changed. Export the approved/draft marker and revision. Retain copy and Markdown download; add a simple print stylesheet and `הדפסה / שמירה כ-PDF` only after core functionality is stable. Browser print is sufficient: no PDF-generation service or DOCX engine. Ensure print excludes chat/navigation controls and preserves Hebrew direction, headers, tables and page breaks. Mark the output as preliminary, not a contract or professional certification.

### 6.3 Open questions are a feature, not a footnote

Maintain a single register in structured state. The live panel and final document display the same IDs, question text, priority, rationale and status. Distinguish a known unknown (e.g., budget not decided) from a contradiction (e.g., two conflicting deadlines) and a missing verification criterion. Do not duplicate pending questionnaire text and stored gaps. Show deferred and unasked relevant questions, not just the active tool call.

For every open item ask: **what needs to be decided, why does it matter, what does it affect, and who can answer it?** Owner and date are optional; if unspecified, leave them unset. When the user answers, retain the evidence and close/reopen the item appropriately. The final document shows unresolved items; answered items remain in history/evidence, not a long appendix by default.

A small interaction that adds depth: clicking `Q-03` from the summary jumps into a focused clarification turn, explaining the implication of leaving it unresolved. The user can answer or defer. This is much more valuable than adding a new dashboard.

## 7. History and resume — practical MVP implementation

History should mean **saved projects**, not just a list of chat transcripts. A user must return to the exact project context: conversation, questionnaire selections, unresolved questions, live state and document edits/approval. A new project must not destroy or mix the previous session.

### 7.1 Recommended storage decision

For the course demo, implement client-side persistence in IndexedDB (a small wrapper such as `idb` or native API), with one project record per stable UUID. No authentication or hosted database is required for this first stage. Do not use browser `localStorage` for an expanding transcript store; it is synchronous and typically small. A tiny last-active-project preference can be stored separately. IndexedDB is still browser-local, not a backup or cross-device sync solution. Clearly communicate this limitation in Hebrew.

If the deployment requires shared access or cross-device persistence, replace the storage adapter with a real authenticated backend store (e.g., managed Postgres) and enforce per-project ownership on every request. Do not expose project data by guessing a UUID. The default implementation in this document intentionally avoids this extra scope. Do not use server filesystem storage as durable storage on serverless hosting.

### 7.2 Record shape and lifecycle

```ts
type SavedProject = {
  id: string;
  storageVersion: number;
  title: string;
  domainLabel?: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatUIMessage[]; // full typed UI parts, not just text
  // If state is replayable, store a revision-tagged cache only, not another authority.
  stateCache?: { revision: number; data: ProjectState };
  review?: {
    text: string;
    sourceRevision: number;
    documentRevision: number;
    approvedDocumentRevision?: number;
  };
};
```

Use the actual UI message format used by `useChat`, including tool inputs, outputs, IDs and part ordering [8]. Preserve evidence references. Do not save API keys, system prompts or hidden server secrets. Minimize sensitive data and avoid storing unnecessary model reasoning/telemetry. If sanitizing reasoning parts, ensure the provider can continue from the sanitized transcript and tool dependencies remain valid; do not indiscriminately remove needed parts.

- Create a project record on the first meaningful submission, not on every visit to the empty landing screen. Use a stable ID and one mounted chat per project (`key={projectId}` if needed). A history route or query parameter can identify a locally saved session, with a graceful missing-record state.
- Save after a user submission, after answering a questionnaire, after completed assistant/tool output, and after edits/approval. Debounce edits and use a transactional write; surface save errors. Do not treat partial streaming output as completed. Save the last valid checkpoint, and allow retry from a saved unanswered user turn when interrupted.
- Before switching or creating a new project while streaming, explicitly stop or finish the active request and checkpoint under the original ID. Avoid writes from an old stream into the newly opened project. On restore, do not trigger automatic `ask_user` continuation twice; test the existing `sendAutomaticallyWhen` predicate and retry path.
- Rehydrate full messages into the chat using the installed SDK's supported initialization API, then replay the state. Validate messages again on the server before model use (already present in the route). Version storage and schema migrations; if a record is unreadable, provide a recovery message and preserve the original data rather than resetting it.
- Keep latest-updated ordering and a short title (first user description fallback; optionally propose a better title once, not on every turn). Add rename and delete with confirmation; remove all associated local state. No folders, tags or advanced search for this release.
- Protect the demo API with a request-size limit, bounded conversation length/token budget, rate limiting and spend controls before public sharing. Avoid logging full project content. Preserve the existing model allowlist and server-side key handling. Let users know that chat content is sent to the AI provider and saved locally. Don't promise confidentiality, regulatory compliance or indefinite persistence.

### 7.3 History interface

Add a compact `הפרויקטים שלי` drawer or narrow sidebar, accessible from the existing site header and landing page. Each row shows title, domain, last-updated date and an optional text status (`בתהליך`, `טיוטה לבדיקה`, `מסמך נבדק`). Opening a row restores the project. A prominent `פרויקט חדש` action creates a clean session. Use existing shadcn primitives and keyboard-accessible controls. On mobile, use a drawer rather than reducing chat width. This should feel like reopening a notebook, not managing a CRM.

## 8. Repository implementation sequence

Keep changes incremental, with independently working checkpoints. Before coding, read `AGENTS.md` and the relevant installed Next.js documentation as the repository explicitly requires. Inspect the latest `main` and adjust paths if the code has moved. Do not blindly copy SDK examples from a different major version.

| Phase | Work | Likely integration points | Exit criterion |
|---|---|---|---|
| 0. Baseline | Run install, lint, typecheck, build; capture existing Hebrew flows; add fixture transcripts | `package.json`, existing files | Baseline is recorded; no regressions hidden by the changes |
| 1. Discovery/state | Define core topics and domain profiles; extend typed updates and evidence; track question lifecycle; update prompt | `lib/project-state.ts`, `lib/discovery-prompt.ts`, `tools/update_project_state.ts`, `tools/ask_user.ts`, `tools/index.ts`, `app/api/chat/route.ts`; proposed new `lib/domain-profiles.ts` | Same initial prompt produces relevant different discovery plans for building vs app; questions resolve or defer correctly |
| 2. Specification | Deterministic structured renderer; grouped outline and question register; revision-aware preview/editor | `lib/project-brief.ts`, `components/project-summary.tsx`, `components/project-review.tsx`, `components/chat.tsx` | Credible Hebrew brief with correct domain sections and unresolved items; manual edits not lost |
| 3. Resume/history | Versioned browser storage adapter, project switcher, checkpoint saves and rehydration | proposed `lib/project-store.ts`, `hooks/use-project-session.ts`, `components/project-history.tsx`; integrate with `components/chat.tsx`, `app/page.tsx`, header/new-project action | Reload, switch and resume without losing answers, tool state or document edits |
| 4. Polish/demo | Hebrew wording, mobile layout, accessibility, print if time, tests and public-demo protections | `app/globals.css`, existing UI components, route/deployment config, README | Stable demonstration, no new unrelated features |

Keep the existing Next.js/React/TypeScript, AI SDK, Zod, shadcn and Gemini stack. Prefer small pure functions and schema tests. No migration to a different framework, no multi-agent orchestration, RAG, or fine-tuning unless evidence shows the basic approach cannot meet the goal.

## 9. Acceptance criteria and evaluation

This is practical MVP verification, not a new formal research requirement. Use fictional project scenarios and do not enter real confidential client data into the demo. Create a small set of repeatable fixtures in Hebrew (e.g., construction, app, organizational change, event, unfamiliar domain, and corrections/conflicts). Run them against the selected model and compare outputs against manually prepared relevant coverage topics. Test deterministically where possible; model phrasing may vary, so assert behavior and invariants rather than exact response strings.

| Scenario | Pass condition |
|---|---|
| Domain adaptation | A renovation and an app project produce materially different topic sets, questions and document sections; neither contains irrelevant mandatory sections |
| Free-text answer | Multiple explicit facts in one response are recorded separately with valid source references; new interpretation remains proposed |
| Ambiguous answer | A vague term is clarified rather than assumed to be an agreed measurable requirement |
| Deferred or N/A | Unknown/deferred items remain actionable; N/A is not treated as missing once the user explicitly excludes it |
| Contradiction/correction | Model identifies conflicting information; confirmed data changes only on evidence or explicit confirmation; affected questions reopen |
| No fabricated facts | No invented budget, dates, permissions, priority, owner, or approval; suggested criteria are clearly labeled |
| Document quality | Professional, concise Hebrew brief with domain-appropriate sections, identifiable requirements, relevant constraints and visible open questions |
| Review integrity | Edit and approve a draft, then change a project fact; the older edits are not lost and the newer revision is not falsely approved |
| Reload/resume | Reload after a completed turn, questionnaire answer, unanswered question, or draft edit; restore the correct state without duplicate generation |
| Isolation | Start two projects and switch between them; no cross-project facts, questions or document contents leak |
| Failure/retry | Failed request, invalid patch, interrupted streaming, or storage failure leaves prior valid data intact and presents a useful Hebrew recovery action |
| Accessibility | Keyboard operation, focus restoration, RTL mixed text, readable narrow-screen tables, contrast and reduced-motion behavior |

Suggested qualitative quality rubric: relevance of the next question, usefulness of the final document, traceability of facts, visibility of unresolved decisions, and avoidance of repeated or leading questions. Score manually on a simple 0–2 scale per dimension (0 fails, 1 partial, 2 passes). Report observations rather than claiming statistically validated accuracy or uncertainty measurements. Include examples of limitations in the final course presentation.

Before calling the iteration complete, run the repository's `pnpm lint`, `pnpm typecheck`, `pnpm build` and relevant tests. The current package has no test script in the reviewed snapshot; introduce a lightweight test setup if necessary (for example Vitest for pure state/renderer logic and a small browser smoke test). Check actual SDK behavior with Gemini rather than assuming generic tool support is sufficient.

## 10. Demo narrative for the lecturer

Show a short, coherent journey, not a feature tour:

1. Open PlanIQ and enter a vague Hebrew project idea (e.g., a home renovation).
2. Show one high-impact domain-specific question, answer it, and show the new requirements/coverage update.
3. Enter a multi-detail answer and defer a decision. Show both the extracted confirmed information and the actionable open question.
4. Open the professional brief; demonstrate the scope, requirements, acceptance conditions and unresolved decisions. Make a correction or confirm a proposed detail, showing human ownership.
5. Start or reopen a second project about app development. Show how the questions and specification differ; return to the first saved project.
6. Explain the method: natural language input → domain and coverage profile → structured state and adaptive questioning → human-reviewed brief. Discuss limits: the model can miss information, misunderstand intent, and requires professional validation for specialized work.

This shows the course's four elements (problem, data, method, conclusions) and the interaction between AI and human intelligence. It demonstrates a practical reduction of ambiguity, not a claim that the system objectively measures entropy or reads a client's mind.

## 11. Research and best-practice references

The recommendations are synthesized from these public sources, reviewed December 2026. The technical details and lightweight scope decisions above are PlanIQ-specific proposals, not requirements from those organizations.

| Ref | Source | How it informs the iteration |
|---|---|---|
| [1] | PMI — [Creating clear project requirements](https://www.pmi.org/learning/library/clear-project-requirements-joint-application-design-6928) and [Developing a complete project scope statement](https://www.pmi.org/learning/library/project-scope-statement-skills-tools-7981) | Define scope, goals, boundaries, assumptions, constraints and success before detailing work. These are educational library articles, not a claim of compliance with the latest PMBOK standard. |
| [2] | Atlassian — [Product requirements document template](https://www.atlassian.com/software/confluence/templates/product-requirements) | Concrete PRD structure for product projects: objectives, metrics, requirements, priorities, questions and exclusions. |
| [3] | Atlassian Team Playbook — [Project Poster](https://www.atlassian.com/team-playbook/plays/project-poster) | Keep the early project definition concise and revisable as understanding develops. |
| [4] | NASA — [Appendix C: How to Write a Good Requirement](https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/) | Clear, traceable, individually referenceable, verifiable and consistent statements; explicit unresolved details. Adapt only the appropriate principles to this student MVP. |
| [5] | WBDG — [Commissioning Documents: Process, Contents, and Acceptance](https://legacy.wbdg.org/building-commissioning/commissioning-documents) | Owner-centered building requirements and evolving expectations, performance goals and review. Inspiration for a preliminary building brief, not an engineering specification. |
| [6] | GOV.UK Service Manual — [Using in-depth interviews](https://www.gov.uk/service-manual/user-research/using-in-depth-interviews) and [Learning about users and their needs](https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs) | Neutral, open questions and flexible follow-up; separate evidenced user needs from assumptions. |
| [7] | Google — [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output) | Schema-conforming data extraction; application-level validation and human confirmation remain necessary. |
| [8] | Vercel AI SDK — [Chatbot message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence) | Preserve full UI messages and validate saved messages with their tools when restoring. The guide is illustrative; its server-side example is not a prescription for browser-local storage. |

## 12. Instructions to the implementation agent

Read this file together with `PROJECT_BRIEF.md`, `DESIGN_GUIDELINES.md`, `DESIGN_IMPLEMENTATION_PLAN.md`, and `AGENTS.md`. Treat the current implementation as the baseline and this file as the proposed next iteration. Keep the entire user-facing experience, questions, document, statuses and validation/error messages in clear natural Hebrew. Preserve the PlanIQ identity, existing RTL and accessibility work. English code identifiers and internal documentation are fine.

Start with the state/discovery layer and test it. Then improve the document renderer and open-question experience; implement durable local sessions and history without sacrificing the working conversation. Make incremental commits, keep the existing flows functional, and document any assumptions, migrations and remaining limitations. If an optional feature threatens the quality of the three core capabilities, drop it.

**Definition of success:** PlanIQ asks better questions, produces a document that someone could actually take to a project kickoff, and lets the user come back tomorrow without losing their work. It does not need to become a complete project management platform.
