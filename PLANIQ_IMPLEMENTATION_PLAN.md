# PlanIQ implementation plan

Planning baseline dated December 5, 2026. All phases require explicit implementation approval. Paths marked **new** are proposed and may be adjusted during the approved phase.

## Executive summary

PlanIQ helps a project manager and client turn uncertain intent into a concise Hebrew requirements brief. The existing MVP already streams a discovery conversation, displays a live summary, and produces an editable Markdown draft with explicit approval and export. Its project facts, questions, and document approval currently live in the page session. The next iteration should make the interview more selective, the requirements traceable, and the result resumable. A client specification should enter that same workflow through an evidence-backed intake review.

The academic anchor is the HIT graduate course on artificial and human intelligence and their integration, taught by Prof. Oded Maimon. [PROJECT_BRIEF.md](PROJECT_BRIEF.md) reports the lecturer's request for a lightweight MVP that guides users effectively in Hebrew. Demonstrate the problem (unclear client intent), data (initial brief or source document and subsequent human answers), method (domain-aware elicitation, evidence validation and human review), and conclusions (which ambiguities were resolved and which still require human judgment). Use fictional inputs and show a limitation alongside a successful interaction. Treat uncertainty reduction qualitatively. The existing-document path extends the product, based on the companion spec.

## Repository assessment

Snapshot: `main` at `19ba8c6`, tracking `origin/main` with no divergence reported by local Git. `PLANIQ_REQUIREMENTS_REVIEW.md` was already untracked. December 4, 2026, in Asia/Jerusalem had zero commits in the locally available refs. The nearest work was December 3. The table describes changes from the actual diffs against the upstream template baseline `4106041`, checked against current source. The design plan describes the work that led to this baseline. The README still opens with the upstream template description, and the implementation details in [HOW_IT_WORKS.md](HOW_IT_WORKS.md) are closer to the current product.

| December 3 commit | Diff findings |
|---|---|
| `7221393` | Added the academic brief, direct Google adapter, server-side Gemini configuration and model allowlist selection. The route retained Gateway fallback paths and the lockfile added the pinned Google adapter. |
| `a65d74c` | Added the design implementation plan and branded assets. The plan assigned an integration owner to the shared chat component. |
| `d8d9d88` | Replaced the baseline styling and layout with Hebrew RTL, Heebo, brand tokens and a branded header/new-project action. |
| `ab4b13e` | Introduced the project entry view and Hebrew examples that populate an editable description. |
| `019e9a2` | Localized composer, messages and questionnaire. Updated the answer flow and loading/error presentation. |
| `ff84f92` | Added the discovery prompt, replay reducer and state-update tool. The route began reconstructing state and recomputing historical state-tool outputs before model conversion. Discovery exposed only its two tools. |
| `39e0144`, `acc591d` | Added pointer styling for buttons, refined question placement and answered-tool presentation, and centralized display through chat message components. |
| `8d736ce` | Added the live sidebar and mobile summary using replayed fields. |
| `a21afd0` | Added deterministic brief building, preview/edit, source-change detection, approval and copy/download. Wired focus back to the review trigger. |
| `19ba8c6` | Added the first-party technical walkthrough and next-iteration roadmap. Application code stayed at the prior baseline. |

Installed versions confirmed from package metadata: Next.js **16.3.6**, React **19.3.0**, AI SDK **7.0.118**, `@ai-sdk/react` **4.0.121**, `@ai-sdk/google` **4.0.82**, Zod **4.6.5**, TypeScript **5.9.3**. The UI uses Tailwind 4, shadcn/Base UI, React Markdown and existing shadcn chat primitives. Local Node was 24.14.1. This assessment is static, with Git and dependency inspection. No app, build, lint, typecheck, test or live provider request was run for this planning pass.

| Capability | Implementation verified by inspection | Gap or risk |
|---|---|---|
| Entry and workspace | `app/page.tsx` selects available models based on server configuration. `components/project-entry.tsx` accepts a free-text idea and editable examples. `components/chat.tsx` owns streaming, the questionnaire lifecycle, summary and review navigation. | No import intake, durable project identity, or saved history. Root navigation starts a fresh session. |
| Provider and transport | `app/api/chat/route.ts` validates UI messages, rejects client system roles, recomputes state tool results and uses `streamText` with a five-step stop condition, 8,192 output tokens, request abort and a 30-second duration setting. `lib/models.ts` configures `gemini-3.5-flash-lite` when the key is present and two Gateway options. | Input length and total traffic are unbounded at application level. Validation accepts a broader tool registry than the two discovery tools exposed to the model. A shape-valid client transcript is not authenticated evidence. Runtime model entitlement and limits remain untested. |
| Discovery and state | `lib/discovery-prompt.ts` already asks for natural Hebrew, contextual questions, contradiction handling and caution about assumptions. `tools/ask_user.ts` accepts one or more questions with exactly three choices. `components/question-card.tsx` supports a write-in. `components/chat.tsx` continues after tool answers and has a retry path that retains answered parts. | No coverage model or authoritative question lifecycle. Prompt guidance alone cannot guarantee one question or prevent repeats. Streaming retry can discard assistant suffixes, which matters once mutations and saves outlive the stream. |
| Evidence and summary | `lib/project-state.ts` replays successful tool inputs and conservatively matches the latest whole response or eligible questionnaire answer. It protects confirmed/N/A fields from unsupported replacement. `components/project-summary.tsx` counts recorded open fields. | Arbitrary field keys, no span/part provenance or cross-item conflict links, and no representation for an important topic that has never been asked. Exact-match evidence alone can associate an answer with the wrong topic. |
| Document and review | `lib/project-brief.ts` groups confirmed, proposed, open and N/A details into deterministic Markdown. `components/project-review.tsx` keeps edits while source changes, blocks approval/export of a stale current draft, allows explicit replacement, escapes generated content and disables raw HTML and images in preview. | State and approval are component-local. No durable revisions, source references, topic-based requirements or GFM tables in this preview. Explicit replacement currently discards the previous working text. |
| Language and visual system | `app/layout.tsx` sets `lang=he`, root RTL, Base UI direction and Heebo. `app/globals.css` uses warm canvas, black ink and red accent. Existing chat, questionnaire and review offer Hebrew labels, mixed-direction inputs, and focus/status affordances. | Some server errors are English. Contrast, keyboard flow and reflow need runtime checks. The existing reasoning display should yield to a short user-facing question rationale in discovery. |

Read [AGENTS.md](AGENTS.md), [DESIGN_GUIDELINES.md](DESIGN_GUIDELINES.md) and [DESIGN_IMPLEMENTATION_PLAN.md](DESIGN_IMPLEMENTATION_PLAN.md) for constraints and implemented UX history. Installed Next guides inspected under `node_modules/next/dist/docs/01-app/`: `01-getting-started/05-server-and-client-components.md`, `01-getting-started/15-route-handlers.md`, `02-guides/data-security.md` and `02-guides/testing/index.md`. Browser storage belongs behind a hydrated client boundary. Route handlers use Web Request/Response. Provider and parser code belongs server-side, and each entry point validates its own input.

## Reconciled product requirements

[PLANIQ_NEXT_ITERATION.md](PLANIQ_NEXT_ITERATION.md) sets product priorities. [PLANIQ_REQUIREMENTS_REVIEW.md](PLANIQ_REQUIREMENTS_REVIEW.md) adds an intake path and quality checks. These decisions resolve their illustrative model and implementation differences.

| Overlap or difference | Decision |
|---|---|
| Facts, requirements and imported entities use overlapping schemas | Use one typed item collection with kind (context, goal, requirement, constraint, exclusion, assumption), stable ID, topic, statement, provenance and disposition. Render distinct sections by kind. Priority and acceptance conditions can carry their own evidence and disposition. Unknown stays unset. |
| Extracted, proposed, confirmed and missing used in multiple senses | Store origin separately from human disposition. Display document-backed pending candidates as extracted and inferred pending candidates as proposed. Explicit human decisions can confirm, reject or mark N/A. Approved document text is a separate revision state. Missing belongs in the issue register. |
| Questions and review issues have competing lifecycles | Use one register for missing, ambiguous, conflicting, duplicate and unverifiable items, with open, deferred, resolved or dismissed disposition and separate last-asked metadata. Derive unasked/asked from that metadata. N/A is an explicit human resolution with a reason. Unknown keeps the issue open and suppresses immediate repetition. Keep conflict evidence from both sides. |
| Transcript replay vs. direct imports and review actions | Preserve deterministic replay semantics with a normalized per-project operation journal for domain state. Keep typed UI messages for display, continuation and evidence. Project changes enter the journal once through validated chat/tool, import or human-review operations. A projection cache can be rebuilt. A review revision stores edited text separately from project facts. |
| History order and completeness | Stabilize the structured state and revision contracts first, then add local restore before integrating import. Document review may finish with unresolved questions. Readiness is derived from specific issues and shown independently of approval. |
| Import-first vs. file-first, and quality review duplication | Ship pasted text through a bounded intake route first, using the shared profiles, issue vocabulary and model. Add PDF then DOCX only after independent adapter qualification. Keep extraction isolated from chat tools and merge only after human review. |
| Human edits and updates | A prose edit affects the document revision. Explicit item correction affects discovery and can stale the document. Never infer approvals from file wording, assistant text, or edits to Markdown. Keep the old wording and evidence on correction and preserve the prior approved revision. |

## Research findings and decisions

Sources were researched for this plan. Complexity refers to PlanIQ implementation effort. Standards and templates inform design choices. Local installed declarations and provider fixtures govern actual compatibility.

| Practice | Application, decision and trade-off | Sources |
|---|---|---|
| Neutral, adaptive interviewing and easy correction | **Adopt, medium.** Start from supplied context, use short open questions for nuance, explain impact on demand, and let people defer or correct. A small curated coverage profile improves relevance without imposing a fixed interview. Ranking needs human fixture review because grammar and schemas cannot detect leading questions. | [GOV.UK interviewing](https://www.gov.uk/service-manual/user-research/using-in-depth-interviews), [Microsoft human–AI interaction guidance](https://learn.microsoft.com/en-us/legal/cognitive-services/openai/overview) |
| Atomic, clear, consistent and verifiable requirements | **Adapt, medium.** Use individually referenceable items, preserve qualifiers, cite evidence, show missing verification and route ambiguity, conflicts and possible duplicates to human review. Avoid conflating priority with extraction confidence. Shared quality rules and context-specific coverage help both entry paths, while human reviewers still assess semantic fidelity. | [NASA requirement checklist](https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/), [NASA requirements definition](https://www.nasa.gov/reference/4-2-technical-requirements-definition/) |
| Concise domain-appropriate briefs | **Adapt, small.** Use common context/scope/constraints/acceptance sections, software workflows and data inspired by PRDs, early owner goals and handover for construction, and baselines and handoffs for process work. Limit editorial variants to topic profiles. A compact document improves review, with source detail available on demand. | [Atlassian PRD](https://www.atlassian.com/software/confluence/templates/product-requirements), [WBDG commissioning documents](https://legacy.wbdg.org/building-commissioning/commissioning-documents) |
| Structured outputs and controlled tool mutations | **Adopt, medium.** Keep streaming discovery and narrow proposal tools. Use tool-free `generateText` with `Output.object({ schema })` for intake and local Zod plus reference/semantic checks after generation. Simple bounded schemas fit Gemini's supported JSON Schema subset. Reject invalid operations atomically. A valid string quote demonstrates provenance while human review establishes interpretation and approval. | [AI SDK structured data](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data), [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling) |
| Context and continuation | **Adapt, medium.** Save typed UI messages and validate on restore. For model context use a bounded projection, unresolved questions and recent complete turns. Preserve linked tool call/result order and required provider metadata. Check the installed Google adapter's thought-signature behavior with a real two-turn fixture before pruning. This adds context assembly complexity but protects latency, cost and reliable continuation. | [AI SDK message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence), [Gemini thought signatures](https://ai.google.dev/gemini-api/docs/thought-signatures) |
| Deterministic extraction before document analysis | **Adapt, medium for paste, medium per binary adapter.** Use verifiable block locations and original text. Evaluate PDF text and DOCX structure on actual Hebrew fixtures. **Defer native multimodal/OCR** until independent evidence and core quality justify it. Gemini public document support cannot establish behavior of the configured model/account/adapter combination. | [Gemini document understanding](https://ai.google.dev/gemini-api/docs/document-processing), [OWASP file upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) |
| Untrusted source isolation and confidentiality | **Adopt, medium.** Document text is data in a tool-free call, intake has no mutation authority, imported context cannot authorize tools, and only validated proposals enter human review. Bound requests and spend, render excerpts as text, minimize retention, and verify configured provider terms before external use. Defensive controls reduce risk even when instructions inside content influence a model response. | [OWASP prompt injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html), [Gemini API terms](https://ai.google.dev/gemini-api/terms), [Vercel Functions limits](https://vercel.com/docs/functions/limitations) |
| Transactional browser persistence and explicit revisions | **Adopt, medium.** IndexedDB is adequate for one local browser profile. Atomic writes and optimistic project revisions prevent stale tabs from overwriting work. Validate/migrate snapshots and retain edited/approved revisions. Recovery states matter because browser storage can be denied, cleared or evicted. Defer cross-device storage until there is a real requirement for authenticated ownership. | [MDN IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Basic_Terminology), [MDN browser quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) |
| Progressive disclosure and RTL accessibility | **Adopt, small per surface.** Keep one obvious next action, a concise current question, drill-down evidence and gap explanations, a preview-first editor, and the existing responsive summary. Use logical CSS properties, `dir=auto`, bidi isolation for IDs and filenames, visible focus and announced states. Narrow tables need a bounded scroll region with accessible labeling or a stacked equivalent. | [W3C bidi examples](https://www.w3.org/International/articles/inline-bidi-markup/bidi_examples.html), [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [shadcn RTL](https://ui.shadcn.com/docs/rtl) |
| Repeatable AI behavior evaluation | **Adopt, medium.** Test invariants with installed SDK mocks and compare Hebrew live runs against annotated fixtures. Record model, prompt revision, results, latency and cost separately from app tests. A limited fixture set supports regression decisions and an honest course demonstration. | [AI SDK testing](https://ai-sdk.dev/docs/ai-sdk-core/testing), [NIST GenAI profile](https://nvlpubs.nist.gov/nistpubs/AI/NIST.AI.600-1.pdf) |

Compatibility evidence: installed `ai/dist/index.d.ts` exposes structured `Output.object`, `validateUIMessages` and `convertToModelMessages`, and `ai/dist/test/index.d.ts` exposes `MockLanguageModelV4`. The installed Google adapter contains thought-signature handling. This verifies API presence only. Phase 1 verifies availability and transport against the configured account when credentials are authorized. Phase 8 verifies intake structured generation independently. Keep Gemini as the Hebrew demo baseline and preserve existing Gateway chat fallback. Intake uses an explicitly configured eligible provider and fails clearly when unavailable. No automatic cross-provider document transfer.

## Recommended target architecture

1. **Workspace and trust boundary.** One project UUID, one mounted workspace per project, and two entry options. Preserve the streaming route and introduce a bounded, non-streaming import route. The browser owns local persistence. Server routes validate all received envelopes, IDs, roles, tool schemas, bounds and allowed operations. Human approval is a local product state, with no external authorization semantics. An authenticated deployment would require server-owned project data and authorization independently of these client records.
2. **One domain projection.** Apply a compact, versioned journal of normalized operations identified by project and operation ID through one pure reducer. Use existing replay to adapt old chat parts. Validate each operation and all references before applying, dedupe retries, and compare base revisions before merging. Source evidence addresses a user message and part or tool call/answer index, or a document block and truthful locator. Preserve the original quote and a precise span where possible. Keep proposal and confirmation commands distinct. Allow a narrow legacy exact-answer transition only for an explicitly linked current answer with unambiguous item identity. Multi-fact paraphrases start pending.
3. **Context and question selection.** Retain the full local record for display and citations. Send bounded model context with domain profile, compact canonical state, eligible issues, and complete recent turn groups. Keep typed, user-sourced tool outputs and needed provider metadata. Model suggests patches or wording; the application gates transitions and chooses eligible questions by conflict/impact, relevance, prior answers and deferrals. Imported content remains labeled as untrusted data. Use one question per turn and free text when meaningful choices are unavailable.
4. **Import intake.** Normalize an input into stable source blocks, extract candidate claims, validate evidence, then analyze quality using shared topics. A single schema-constrained call may be used for the first slice if assertions and findings validate independently. Split calls only if measurement shows an advantage. Bind results to the originating intake/project and base revision. Explicit user acceptance creates a typed import operation. Use a bounded source selection for future prompts. Keep referenceable excerpts, import limitations and locators locally, with deletion support. Discard raw uploads and unneeded full source text after intake.
5. **Living document.** Render canonical state deterministically into one Hebrew brief and show the same review surface for both entry modes. Keep a generated baseline, editable text, source-spec revision and immutable approved or superseded checkpoints. Increment the source-spec revision for material brief input changes. Navigation, nonmaterial transcript turns and UI saves leave it stable. When a draft goes stale, offer preview and explicit replacement, preserving the existing text. Historical exports carry their original revision and state.
6. **Local storage.** One versioned record contains metadata, typed transcript, canonical journal, evidence and review revisions, with in-flight UI state represented as recoverable checkpoints where needed. Project write revision is distinct from source-spec revision. Use one IndexedDB transaction per checkpoint and reject stale writers. Save user answers before sending, preserve coherent pending questionnaire state and skip automatic generation on restore. Keep the storage schema version independent of the domain schema version. Use migration fixtures and retain unreadable data for recovery.

## Phased implementation roadmap

Every phase starts at `Not Started`. A sub-phase checkbox records its acceptance evidence. Existing commands and shared quality gates are defined below. New test paths are illustrative. Phase 1 chooses the lightest repeatable harness that supports the installed TypeScript and route boundaries.

### Phase 1 — Reproducible baseline

**Status** `Complete` · **Complexity** Small · **Dependencies** None.

**Objective** Establish a reliable comparison point for the existing Hebrew flow and installed provider stack.

**Current state** Lint, typecheck and build scripts exist. The repository has no test script or committed behavioral fixtures.

**Expected outcome** A future agent can reproduce baseline behavior and distinguish local regressions, existing defects and unavailable provider checks.

**Rationale** Existing discovery and review behavior should survive every later phase.

**Scope** Record current checks and two representative transcripts, capture known edge cases, and establish a minimal fixture harness.

**Non-goals** Feature fixes, new providers, broad tooling changes, public deployment.

**Affected files** Existing `package.json`, `README.md`, `app/api/chat/route.ts`, `components/chat.tsx` and `components/project-review.tsx` for inspection or the narrow test script. New `tests/fixtures/` and `tests/baseline.test.ts` as needed.

**Technical approach** Start with fictional renovation and app cases, current tool part shapes, and provider-independent assertions. Prefer the Node test runner if feasible with project imports, otherwise one minimal TypeScript-aware runner.

- [x] **1.1 — Record repository and provider baseline.** With no prerequisites, run existing scripts and walk the current entry, questionnaire, retry, review and export paths using `package.json` and current UI/route. Expected result is a pass, fail or blocked record for each check, including the configured model and any network/font/build blocker. Verify one live multi-step Gemini conversation when authorized credentials exist, and record provider availability as blocked otherwise.
- [x] **1.2 — Capture stable regression fixtures.** After 1.1, add synthetic transcript and brief fixtures under `tests/` and assert exact-answer replay, protection of confirmed data and unresolved-item export. Expected result is a repeatable no-credential run with both domain fixtures and documented commands. Verify a deliberate fixture mismatch fails the check.

**Acceptance criteria** Two domain cases, one answered questionnaire continuation, one retry, and one edit/approve/export baseline are recorded. At least one repeatable offline check covers reducer/review inputs.

**Verification plan** `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm dev`; chosen fixture command recorded in the phase notes.

**Risks and edge cases** Credential access, environment-dependent font fetch and baseline bugs may block runtime claims. Never copy real customer text or secrets into fixtures.

**Definition of done** Baseline results, fixtures, exact commands and open environment blockers are recorded.

#### Phase 1 verification record

Baseline at `19ba8c6` on `main`, Node 24.14.1 and Next.js 16.3.6.

| Check | Observed result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm dev` | Exit 127 because pnpm was absent from PATH. Corepack could not resolve the npm registry in the standard sandbox. |
| `npm run lint`, `npm run typecheck` | Both passed. The baseline agent also passed `node_modules/.bin/eslint` and `node_modules/.bin/tsc --noEmit --incremental false`. |
| `npm run build`, `node_modules/.bin/next build` | Exit 1. Runs encountered a Turbopack worker port permission error or a Google Fonts fetch failure for Heebo and Geist Mono. A separate public Heebo CSS request returned 200. |
| `npm run dev -- --hostname 127.0.0.1`, `node_modules/.bin/next dev --hostname 127.0.0.1 --port 3171` | Fresh startup blocked by sandbox loopback permissions or the existing dev instance. The existing instance on port 3000 returned 200 and was used for browser checks. |
| Synthetic appointment app, Chrome at 390 px | Blank entry validation and example selection worked. A write-in answer triggered continuation. After an injected stream failure, retry retained the answer and discarded partial output. Edit, preview, approve, copy and Markdown download worked. New source disabled stale draft export until replacement, and a later edit reset approval. |
| Synthetic apartment renovation, Chrome at 1440 px | Entry and the pending questionnaire rendered in Hebrew RTL. Draft download included the unanswered occupancy question and returning from review restored focus. The temporary browser harness did not complete the radio option click. Neither viewport showed page-level horizontal overflow. |
| Live `gemini-3.5-flash-lite` | The agent's first request returned HTTP 200 with both discovery tools, then its harness stalled selecting a Hebrew label. Lead reran with a role-based selector via `node /tmp/planiq-phase11.5uTeUf/lead-walk.cjs --live` (exit 0). Both responses returned 200. The second request carried the exact submitted Hebrew answer and two tool parts with Google thought-signature metadata. The second stream stopped with no text or tool output. The bounded runner intercepted one additional attempted request without forwarding it. Draft download succeeded. |

The Chrome walkthroughs used a temporary runner with intercepted synthetic SDK streams for the two offline cases, and a separate live mode for the provider check. The live run verifies the questionnaire round trip and metadata transport. The empty second response and additional attempted request are baseline observations for later discovery work. Build and fresh dev startup are still environment-dependent.

Phase 1.2 added a dependency-free `npm test` script using Node 24's test runner and native TypeScript support. The four tests in `tests/baseline.test.mjs` verify exact questionnaire answer and source replay, protection from unsupported overwrites during retry-style replay, and both Markdown briefs, including the app's recorded unknown and pending question. The agent deliberately changed the expected app Markdown and observed 3 passes, 1 failure and exit 1. After restoration, the agent and lead independently obtained 4 passes using `npm test`. The lead also reran `npm run lint`, `npm run typecheck` and `git diff --check`, all with exit 0. See `tests/README.md` for reproduction.

### Phase 2 — Canonical state and evidence

**Status** `Complete` · **Complexity** Medium · **Dependencies** Phase 1.

**Objective** Accept and replay auditable project changes with stable IDs and human-controlled transitions.

**Current state** The flat field reducer matches recent whole answers and recomputes historical tool outputs.

**Expected outcome** A multi-fact answer can produce multiple linked proposals, and confirmed items survive unsupported overwrites and retries.

**Rationale** Both entry paths and later revisions need one source of truth with meaningful provenance.

**Scope** Versioned items, issue primitives, evidence resolver, atomic operations, legacy adapter, explicit confirm/correct commands.

**Non-goals** Import UI, indexed persistence, document redesign, semantic claims based solely on substring matching.

**Affected files** Existing `lib/project-state.ts`, `tools/update_project_state.ts`, `tools/index.ts`, `app/api/chat/route.ts`, `components/chat.tsx` and `components/project-summary.tsx`. New `lib/project-evidence.ts` and `tests/project-state.test.ts` if needed.

**Technical approach** Adapt legacy transcripts to the shared reducer. Keep the existing summary/brief working through a temporary projection. Bind operations to project, revision and stable identity. Accept client data as untrusted representations of local activity. Preserve validation for legacy tool parts on restore.

- [x] **2.1 — Implement the state and evidence contract.** After Phase 1, extend `lib/project-state.ts` with item/issue schemas, deterministic validation and conversation/document evidence variants. Expected behavior is atomic rejection for missing references, wrong source/part, duplicate IDs or stale base revisions. Verify same operation replay leaves IDs and revision unchanged, and two non-overlapping facts in one answer can point to distinct verified spans.
- [x] **2.2 — Connect chat and human decisions.** After 2.1, wire the existing state tool, route and summary to the shared reducer, exposing simple confirm and correct actions. Expected behavior is that assistant patches propose changes, an explicit correction preserves old evidence and invalidates dependent conclusions, and old questionnaire fixtures still render. Verify unsupported replacement and a spoofed approval field cannot promote a proposal, and round-trip the legacy transcript.

**Acceptance criteria** Every confirmed item traces to an allowed scoped answer or explicit human decision. Duplicate operations do not change projected state. Invalid patch batches leave the entire prior projection intact.

**Verification plan** Run lint/typecheck and focused state/replay tests. In the existing UI confirm, correct and retry a fictional item.

**Risks and edge cases** Long Hebrew answers, repeated quotes, answer offsets, generic affirmative answers and same-key collisions. Guard exact-match promotion by the linked active question and item.

**Definition of done** The legacy flow stays usable and state, evidence and transition fixtures pass.

**Verification record.** Phase 2.1 passed all eight tests at handoff, including the four original Phase 1 regressions. The state tests cover distinct half-open UTF-16 evidence spans in one answer, source and reference validation, atomic rejection, exact operation replay, and evidence retention with transitive invalidation after correction.

Phase 2.2 sends assistant proposals through the same reducer on the server and during transcript replay. Explicit summary decisions travel in a separate, validated local journal anchored to accepted tool calls. Legacy summaries still use the existing brief projection, with scoped promotion limited to the first matching single-field update after a single answered choice.

Lead verification passed `npm test` (11 tests, including all four Phase 1 regressions), `npm run lint`, `npm run typecheck`, and `git diff --check`. A synthetic Chrome run against the existing local server confirmed Hebrew RTL, confirmation, correction, and retry with the same decisions in the retry request. Local route checks returned HTTP 400 for an assistant proposal spoofing confirmed status and a decision with no valid anchor. The browser intercepted chat streams. Live Gemini and production build were outside this verification pass. The Phase 1 empty Gemini continuation remains open.

### Phase 3 — Domain-adaptive discovery and open questions

**Status** `Complete` · **Complexity** Medium · **Dependencies** Phase 2.

**Objective** Select one relevant clarification from a visible, actionable register.

**Current state** Prompt-only domain adaptation, fixed-choice tooling and a count of existing open fields.

**Expected outcome** Distinct conversations for renovation, app and process projects, with a path to revisit deferred or conflicting decisions.

**Rationale** Interview depth is the core academic demonstration and the mechanism for strengthening the brief.

**Scope** Common and domain topics, generic/mixed fallback, issue lifecycle and ranking, bounded conversational context, summary integration and mobile interactions.

**Non-goals** Multi-agent orchestration, hard-coded interview scripts, confidence scores, exhaustive completion claims.

**Affected files** Existing `lib/discovery-prompt.ts`, `lib/project-state.ts`, `tools/ask_user.ts`, `app/api/chat/route.ts`, `components/chat.tsx`, `components/question-card.tsx`, `components/project-summary.tsx`, `components/chat-message.tsx`. New `lib/domain-profiles.ts` and `tests/discovery.test.ts`.

**Technical approach** Use compact curated software, construction, organization, event and generic topics with bounded contextual additions. Surface blocking conflicts first, then scope and acceptance. Preserve complete tool groups in the limited history. Prefer one visible question, either selected free text or one questionnaire. Keep the existing three-choice format where meaningful, and keep older multi-question parts readable.

- [x] **3.1 — Add profiles, conflict handling and selection.** After Phase 2, use domain topics and shared issue types to create/resolve gaps, rank eligible issues, and suppress already answered or deferred issues until an explicit reopen or material conflict. Expected behavior is no question repeats for a settled topic and two linked sources for a conflict when available. Verify fixed Hebrew inputs select distinct topic sets, preserve corrections and defer without closing.
- [x] **3.2 — Integrate interview and question register.** After 3.1, wire chat/prompt, bounded context, `ask_user` and responsive summary. Validate one newly issued question per turn at the boundary, use a safe fallback for malformed output, and keep free text, unknown, N/A, deferral and resume actions. Expected behavior is a visible count of real outstanding issues, with optional brief impact rationale and one next question. Verify at desktop and mobile widths, with an older tool turn plus a new continuation.

**Acceptance criteria** No new multi-question tool requests. Fixtures cover answered, unknown, deferred, reopened and N/A states. One resolved issue cannot be newly selected without a recorded reopen. Document and source evidence remain accessible when model history is pruned.

**Verification plan** Run lint/typecheck and discovery fixtures. Walk three domain conversations and one mixed-domain correction using the quality matrix.

**Risks and edge cases** Ambiguous domain, unanswered blocking issue, stale context after correction, and clipped tool results. Reveal short rationale instead of exposing internal reasoning.

**Definition of done** Three domain transcripts and one retry/deferral path demonstrate the stated behavior.

**Verification record.** Phase 3.1 passed 15 offline tests at handoff, including all 11 existing regressions. The new fixtures cover distinct Hebrew renovation, software, and organizational topics, plus event, generic, and mixed fallback. They also cover known, unknown, N/A, deferred and reopened questions, and a mixed-domain correction with two linked conflict sources.

Phase 3.2 passed `npm test` (19 tests including all 11 existing regressions), `npm run lint`, `npm run typecheck`, and `git diff --check`. The integration fixtures cover malformed or duplicate question proposals, replay and outstanding counts, conflict citations, and an older multi-question tool group with Gemini metadata surviving pruning. Synthetic Chrome walkthroughs rendered one RTL question for renovation, software, and organizational projects at 390 and 1360 px. They exercised free-text continuation and mobile deferral, retry, and explicit reopen.

One authorized live smoke with a fictional renovation project made two requests to `gemini-3.5-flash-lite`. Both returned HTTP 200 with one visible question and no stream errors. The second request contained the answered questionnaire and two signature-bearing parts. The second stream contained state-tool updates and a next question, so the Phase 1 empty-continuation observation did not recur in this sample. The final conflict citation change was verified offline. Production build verification remains blocked. Turbopack hit a sandbox port-binding restriction and the webpack fallback failed while parsing TypeScript's `--showConfig` output.

#### Phase 3 focused correction — Discovery question-selection, wrap-up gating & diagnostics (2026-12-05)

- [x] **3.3 — Surface eligible curated gaps before question formulation, gate wrap-up, add bounded recovery & safe diagnostics.** Updated [lib/domain-profiles.ts](lib/domain-profiles.ts) (`eligibleCuratedGaps`, skipping invalidated issues in `draftDiscoveryGaps`, and treating confirmed/human-corrected items without `evidenceIds` as addressed), [lib/discovery-prompt.ts](lib/discovery-prompt.ts), [lib/project-state.ts](lib/project-state.ts) (`applyChatProposalWithDiagnostics`), [tools/update_project_state.ts](tools/update_project_state.ts), [tools/index.ts](tools/index.ts), and [app/api/chat/route.ts](app/api/chat/route.ts). Eligible curated gaps now enter `prepareStep` (gated by `!summaryRequested`) so Gemini can propose and formulate contextual questions with meaningful choices or free text within the existing multi-step `streamText` run while preserving contextual-first priority across existing, unfamiliar (`generic`), and mixed domains. `assessBeforeWrapUp` now triggers only when no eligible contextual issues and no unaddressed curated gaps remain. When a turn ends without a valid `ask_user` (text-only completion, rejected proposals, or exhausted 5-step budget), any server-drafted curated gap is recorded through `applyChatProposalWithDiagnostics` with `LOCAL_DISCOVERY_CALL_PREFIX` for deterministic replay, followed by at most one deadline/abort-bounded `generateText` recovery call (with schema-only `update_project_state` declared for history compatibility and `maxOutputTokens: 2048`) when the target issue was not yet presented, keeping deterministic `buildFallbackQuestion` as last-resort recovery. Added privacy-safe structured logs via [lib/logger.ts](lib/logger.ts) (`discovery.state_update`, `discovery.question.selected`, `discovery.question.fallback`, `discovery.wrap_up`) with counts, reasons, and static/sanitized topics only.
  - **Offline verification:** Extended [tests/chat-models.test.mjs](tests/chat-models.test.mjs), [tests/discovery-chat.test.mjs](tests/discovery-chat.test.mjs), and [tests/discovery.test.mjs](tests/discovery.test.mjs). `npm test` passed **42/42** tests; `npm run lint`, `npm run typecheck`, and `git diff --check` passed.
  - **Live Gemini smoke (2026-12-05, `gemini-3.5-flash-lite`, fictional Hebrew Pilates studio brief):** Run 1 Turn 1 succeeded (`2` upstream calls, `source="model"`, curated `scope` gap with 3 studio-specific Hebrew choices, 0 fallback; Turn 2 rejected in harness with HTTP 400 / `0` upstream calls due to empty synthetic assistant message `id`). Run 2 completed full 2-turn continuation: Turn 1 succeeded in `2` upstream calls (`source="model"`, `isCurated=true`, `topic="scope"`, 3 choices, 0 fallback); Turn 2 hit `duplicate-id` rejections on model state proposals across 5 steps, then cleanly drafted the next curated gap (`acceptance`, `source="server_curated_gap"`, `accepted=true`) and generated a studio-specific Hebrew free-text question via 1 bounded recovery call (`source="recovery_model"`, `choices=[]`, `6` total upstream calls = 5 steps + 1 recovery, 0 deterministic fallback, 0 stream/Gemini turn-order errors).
  - **Follow-up duplicate-ID fix (2026-12-06):** After live logs reproduced the Turn 2 `duplicate-id` retry loop, extended `applyChatProposalWithDiagnostics` in [lib/project-state.ts](lib/project-state.ts) to classify duplicate rejections into privacy-safe enum codes (`duplicate_evidence_id`, `duplicate_item_id`, `duplicate_issue_id`, `duplicate_reference_id`), added static `lastStateUpdateHint` in [app/api/chat/route.ts](app/api/chat/route.ts), and clarified append-only ID uniqueness across `evidence`, `items`, and `issues` in [lib/discovery-prompt.ts](lib/discovery-prompt.ts) and [tools/update_project_state.ts](tools/update_project_state.ts). Verified offline (`npm test` 42/42, `npm run lint`, `npm run typecheck`, `git diff --check`) and in a 3-turn live dev-server `software` session: Turn 1 (`2.0s`, `stepCount=2`, `source="model"`, curated `software_scope`, 3 choices), Turn 2 (`2.2s`, `stepCount=2`, `source="model"`, `isCurated=false` contextual free-text, 0 `duplicate-id` rejections), Turn 3 (`2.8s`, `stepCount=2`, model recorded item with `issueCount=0`, `server_curated_gap` drafted `acceptance`, `source="recovery_model"` formulated free-text question, 0 deterministic fallback).
  - **Remaining limitations:** Production build and formal multi-viewport browser walkthrough were outside the scope of this backend discovery correction.

### Phase 4 — Professional, source-linked requirements brief

**Status** `Complete` · **Complexity** Small · **Dependencies** Phase 3.

**Objective** Render a concise Hebrew brief from the canonical project with appropriate sections and visible gaps.

**Current state** The renderer groups flat fields by status and the review surface previews editable Markdown.

**Expected outcome** A kickoff-ready draft with stable IDs, referenceable evidence and domain-relevant scope and constraints.

**Rationale** A structured artifact lets the user inspect what is agreed and what remains uncertain.

**Scope** Topic-based rendering, evidence citations and limitations, acceptance/priority labels, open/deferred questions, safe responsive GFM preview.

**Non-goals** New editor, automatic prose writing, paid export service, print-to-PDF.

**Affected files** Existing `lib/project-brief.ts`, `components/project-review.tsx`, `components/chat.tsx`, `app/typeset.css`. New `tests/project-brief.test.ts`.

**Technical approach** Keep a pure deterministic renderer and existing reviewer. Use concise narrative context, scope and exclusions, stakeholders where known, requirements, constraints and decisions. Escape table pipes, newlines and markup, and keep citations compact. Use installed `remark-gfm`. Sanitize or restrict links and keep excerpts text-only.

- [x] **4.1 — Render the canonical brief.** After Phase 3, update `lib/project-brief.ts` and fixtures. Expected behavior is stable IDs, ordering and evidence links across repeated renders. Verify renovation and software fixtures produce distinct sections, pending items and unknown criteria are labeled, and all open/deferred issues remain visible.
- [x] **4.2 — Integrate safe preview and export.** After 4.1, use the current reviewer, copy and Markdown download. Expected behavior is previews that handle mixed Hebrew/English tables, untrusted excerpts and long cells within the layout. Verify 320 px and 390 px reflow and text-only handling of raw HTML/remote images with literal input fixtures.

**Acceptance criteria** Repeated renders of the same state and metadata are byte-identical. Required IDs, relevant topics, uncertainty and evidence are present in both preview and export. No invented metrics, priorities or dates.

**Verification plan** Run renderer fixtures, lint/typecheck, and manual Hebrew preview/copy/download at mobile and desktop widths.

**Risks and edge cases** Long IDs, pipe characters, blank sections, nested quotes and sensitive excerpts. Evidence detail should be opt-in in the UI and minimal in ordinary exports.

**Definition of done** Representative Hebrew exports and responsive evidence are recorded, with the existing review interaction intact.

**Verification record.** Phase 4.1 passed all 22 tests at handoff, including all 19 earlier regressions. Three renderer fixtures verify byte-identical canonical output, distinct Hebrew renovation and software sections, visible uncertainty and open/deferred topics, stable IDs and source locators, and literal GFM cells for pipes and untrusted content. The legacy renderer and original fixtures remain intact.

Phase 4.2 passed `npm test` (23 tests, including all 19 earlier regressions), `npm run lint`, `npm run typecheck`, and `git diff --check`. Synthetic Chrome walkthroughs verified software, renovation, and organizational previews at 320, 390, and 1360 px. All showed Hebrew RTL, canonical IDs, source references, and an unresolved issue. The mobile tables scrolled within keyboard-focusable regions without widening the page. Raw HTML remained text, remote images showed alt text without making a request, and edit, approve, copy, Markdown download, and return to chat worked. The clipboard and downloaded Markdown matched byte for byte at all three widths. Production build was not rerun due to the existing Phase 3 environment blockers.

#### Phase 4 focused correction — Client-facing Hebrew specification & draft-only synthesis

- [x] **4.3 — Replace internal-dump rendering with a client-facing specification and bounded draft-only AI synthesis.** Upgraded [lib/project-brief.ts](lib/project-brief.ts) with one shared canonical projection (`projectBriefFacts`), project-specific H1 titles, domain-adaptive Hebrew prose/lists/selective tables without generic section-intro filler, human-friendly identifiers (`OBJ-01`, `REQ-01`, `INT-01`, `AC-01`, `PROP-01`, `DEC-01`), explicit completeness notices that do not contradict excluded topics, separated confirmed facts, unconfirmed proposals, unresolved decisions, and concise not-applicable exclusions, internal `ProjectBriefArtifact.traceability` (omitted from client-facing Markdown), and clean Markdown escaping without HTML-entity noise. Added [lib/brief-synthesis.ts](lib/brief-synthesis.ts) and `POST /api/brief` ([app/api/brief/route.ts](app/api/brief/route.ts)) for one bounded, evidence-grounded Gemini `Output.object` synthesis call triggered only on explicit draft generation or regeneration in [components/chat.tsx](components/chat.tsx) and [components/project-review.tsx](components/project-review.tsx), with a compact Gemini wire schema plus local Zod validation, strict source-key/authority/metadata/numeric validation, stale-response protection, manual-edit preservation, and a visible deterministic fallback notice. Verified offline (`npm test` 31/31, `npm run lint`, `npm run typecheck`, `git diff --check`), with two bounded live `gemini-3.5-flash-lite` smoke checks (barbershop and community-event fixtures, both `mode=ai`, `fallback=false`), and with a headless Chrome walkthrough on `http://localhost:3000` covering live draft generation, manual editing, navigation persistence, approval, Markdown export, and explicit regeneration (2 `/api/brief` calls total, 0 page errors).

### Phase 4A — Production Readiness & Vercel Verification

**Status** `In Progress` · **Complexity** Small · **Dependencies** Phase 4 and the existing Vercel–GitHub integration.

**Objective** Verify the existing Vercel Hobby demo and restrict the production chat route to the Free Tier–eligible direct Gemini model.

**Current state** [PlanIQ production](https://planiq-taupe.vercel.app/) is serving the Phase 4 interface. The deployed API still accepts Gateway model IDs at model selection. A local provider guard is ready for approval. The Google project tier and active Firewall configuration require dashboard confirmation.

**Expected outcome** Production uses direct `gemini-3.5-flash-lite`, rejects other models before invoking a provider, handles an absent key in Hebrew, and completes a synthetic questionnaire-to-export walkthrough behind a verified demo quota control.

**Rationale** The live demo depends on predictable free-tier behavior and a recoverable interview.

**Scope** Existing production alias, read-only deployment evidence, production provider guard, focused tests, and a proposal for one Hobby Firewall rule.

**Non-goals** New deployment pipeline, project or infrastructure, paid services, application-wide security work, and Phase 5.

- [ ] **4A.1 — Production readiness.** Inspect the App Router environment and provider path. In production allow only direct Gemini, including when the model is omitted. Reject Gateway and unsupported models with HTTP 400 and no provider call. An absent or blank Gemini key returns HTTP 503 and shows a Hebrew unavailable state; a provider failure must never trigger fallback. Keep development model choices. Verify server-only credentials in the page and route, then check the existing demo protection. The code and mocked checks passed. The hosting access control remains unverified.
- [ ] **4A.2 — Production verification.** Inspect the production alias and Vercel status after 4A.1. Verify Phase 4 behavior, source commit, successful build, Hebrew RTL, asset HTTP success, 320/390/desktop reflow, edit and Markdown export. Perform one synthetic two-request questionnaire conversation and require a useful second response without a stream error. Verify a non-Gemini request is rejected at model selection without a provider call. Observe a 429 from the approved demo throttle if installed. The current alias, deployed UI and GitHub build status passed. The corrected continuation and provider guard still need verification after an approved push.

**Affected files** Existing `lib/models.ts`, `lib/discovery-context.ts`, `app/page.tsx`, `app/api/chat/route.ts`, and `README.md`. New `tests/chat-models.test.mjs`. No Vercel, GitHub Actions or environment configuration files added.

**Technical approach** Use `NODE_ENV=production` and the existing server-side `@ai-sdk/google` path. Apply the model check before transcript validation and provider execution. Gemini Free Tier eligibility comes from the model pricing, while the configured project's actual tier is an account setting. [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [Gemini billing tiers](https://aistudio.google.com/docs/billing)

**Acceptance criteria** A mocked provider sees only direct Gemini fetches for omitted and pinned model requests, including on error. Gateway IDs are rejected before any fetch. Missing keys produce a Hebrew unavailable message and HTTP 503. The current Vercel deployment is Ready and traceable to reviewed source. The smoke completes a questionnaire continuation and exports edited Markdown, and the demo quota control returns HTTP 429 for a request beyond the approved limit.

**Verification record** (2026-12-05)

| Check | Actual result |
| --- | --- |
| Repository guard | `npm test` passed 25 tests, including two new model and mocked route tests. `npm run lint`, `npm run typecheck`, and `git diff --check` passed. The no-key API was tested. The new no-key page was typechecked and has not been rendered in production. |
| Alias and build | The public homepage returned HTTP 200 from Vercel. The supplied production logs tie the public alias to deployment `dpl_FD2iThLgf6zZbkdV4omcsrvP2cSL`. That deployment matches the successful [Vercel status](https://vercel.com/elior-abaevs-projects/planiq/FD2iThLgf6zZbkdV4omcsrvP2cSL) on GitHub `main` SHA `39eaf4f362073a6755cc0993fa61e021eea1daab`. The local production build was not repeated. |
| Live synthetic Gemini | Request one returned HTTP 200 with a state tool and one visible questionnaire. Request two carried the answer and one signature-bearing part, returned HTTP 200 and produced a state tool input, then finished with `finishReason: error` and no next question or text. The register displayed two rows. End-to-end provider verification failed in this sample. |
| Runtime diagnosis and local fix | The supplied production logs show direct Gemini rejecting function calls that follow model-only turns and requests ending on a model turn, with upstream HTTP 400 `INVALID_ARGUMENT`. The Gemini-only step preparation now removes model-only blocks that break turn ordering and preserves signed call/answer pairs. The Google adapter request-body regression passed. One local, two-request live Chrome smoke returned HTTP 200 for both requests, including an answered questionnaire with two signature-bearing parts and a new question after continuation. All 25 tests, lint, typecheck and diff checks passed again. The fix has not been deployed. |
| Deployed UI with intercepted chat | Chrome passed Phase 4 preview, editing, approval, copy and Markdown download at 320, 390 and 1360 px. RTL and reflow held with 15 successful static asset responses per viewport. Preview blocked remote image loads. Clipboard and download matched. These browser cases made no provider calls. |
| Deployed Gateway selection | A POST with an existing Gateway ID and a null transcript returned HTTP 400 `Invalid messages.`, showing the current build lets the ID reach transcript validation. This probe made no provider call. After an approved push, repeat it and require the model-unavailable HTTP 400 instead. |
| Demo protection | Public browsing and one valid synthetic request succeeded. No application access gate exists and the live Firewall settings and usage tier were inaccessible. No traffic-volume test was run and no settings were changed. |

**Smallest proposed protection** Use the single included Hobby WAF rate-limit rule if available. In the `planiq` project, open **Firewall → Configure → New Rule**. Match **Request Path equals `/api/chat`** and **Request Method equals `POST`**. Select **Rate Limit → Fixed Window**, count by **IP**, start at **8 requests per 60 seconds**, and return **429**. Review current included usage and confirm the rule is free before publishing. This limits bursts; distributed traffic can still consume the Free Tier project quota. An invited-only access gate would be a separate decision. Activation awaits owner approval. [Vercel WAF rate limits and Hobby allowance](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

**Remaining dashboard checks**

1. In **Vercel → planiq → Overview → Production Deployment**, confirm the production alias is attached to the Ready deployment and check its source SHA against GitHub. Open **Build Logs** for the final successful build. [Vercel deployment metadata](https://vercel.com/docs/deployments) · [Vercel build logs](https://vercel.com/docs/deployments/logs)
2. In **Vercel → planiq → Settings → Environment Variables**, confirm that `GEMINI_API_KEY` is set for Production and has no `NEXT_PUBLIC_` prefix. In **Google AI Studio → API Keys**, identify its project and confirm its billing tier is **Free**. Do not reveal the key or enable billing.
3. After an approved push, in **Vercel → planiq → Logs**, filter **Environment = Production** and **Request Path = `/api/chat`** while repeating the two-request synthetic smoke. Require a useful continuation and no Gemini turn-order errors. [Vercel runtime logs](https://vercel.com/docs/logs)
4. In **Firewall → Configure**, verify existing rules. After approval and publication of the proposed rule, confirm the endpoint-rule traffic in Firewall, and use nine invalid-transcript POSTs from a single IP within 60 seconds during a quiet window to check for a 429 without invoking any provider.

**Risks and edge cases** HTTP 200 alone is insufficient for a streaming success. A successful local continuation does not establish that the deployed fix works. Hobby standard deployment protection leaves the production domain public. [Vercel deployment protection](https://vercel.com/docs/deployment-protection)

**Definition of done** The approved guard is deployed, exact source and build are attested, Free Tier and quota protection are verified, and a live synthetic continuation completes. No commits, pushes, redeploys, or settings changes took place during this verification.

### Phase 5 — Revision-aware editing and approval

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phase 4.

**Objective** Bind approval to exact reviewed text and preserve prior edits when project information changes.

**Current state** `ProjectReview` keeps one draft and a boolean approval in component state, with an explicit destructive replacement action.

**Expected outcome** Users can review and approve one revision, inspect newer generated content, and retain the prior text and status.

**Rationale** Document approval and discovery readiness are different decisions. History needs revision data independent of view mounting.

**Scope** Source revision, working draft, immutable review checkpoints, explicit replacement and accurate historical export.

**Non-goals** Rich text, automated merges, electronic signatures, implied contractual acceptance.

**Affected files** Existing `components/project-review.tsx`, `components/chat.tsx`, `lib/project-brief.ts`. New `lib/project-revisions.ts`, `tests/project-revisions.test.ts`.

**Technical approach** Lift review state to the project session. Record immutable approved or superseded snapshots and compact revision metadata. Approval requires exact current revision, nonempty text and a current source-spec revision. Allow incomplete approval with visible outstanding issues.

- [ ] **5.1 — Implement revision transitions.** After Phase 4, model create, edit, approve, stale and replace transitions in `lib/project-revisions.ts`. Expected behavior is preserved snapshots, explicit new approval after edits or material changes, and no staleness from navigation. Verify approve, edit, source update, replace, and reapprove transitions.
- [ ] **5.2 — Wire the review surface.** After 5.1, show revision/status, compare an updated generated draft with current edits, and allow deliberate replacement or retention. Expected behavior is recoverable old text and truthful export labels. Verify a draft with two open issues can be approved and still lists both.

**Acceptance criteria** Reopening review retains working text and approval. A source change does not silently overwrite user edits or approve newer content. Historical revision export identifies its original revision.

**Verification plan** Run lint/typecheck and revision tests, then exercise review/return focus and copy/download after changes.

**Risks and edge cases** Stale async actions, source changes that leave rendered text unchanged, and Markdown edits with conflicting embedded status claims. Generate authoritative status metadata from the revision outside editable body text.

**Definition of done** The review lifecycle passes transition and UI scenarios and exposes serializable state for Phase 6.

### Phase 6 — Local project history and recovery

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phase 5.

**Objective** Restore exact project context and review state after reload or switching.

**Current state** Browser memory holds all state. The new-project action cannot reopen prior work.

**Expected outcome** Saved projects reopen on the same browser with their transcript, pending question, requirements, edits and approved revisions.

**Rationale** Requirements are developed across sessions. Restoring an incomplete turn must preserve the user's answer and prior durable state.

**Scope** IndexedDB record, checkpoints, migrations, loading/errors, safe switching, rename and delete.

**Non-goals** Accounts, sync, hosted databases, collaboration, folders or advanced search.

**Affected files** Existing `components/chat.tsx`, `components/site-header.tsx`, `components/new-chat-button.tsx`, `app/page.tsx`. New `lib/project-store.ts`, `hooks/use-project-session.ts`, `components/project-history.tsx`, `tests/project-store.test.ts`.

**Technical approach** Create records on meaningful submission. Save accepted operations and revision snapshots atomically with typed transcript parts. Use a guarded checkpoint and explicit recovery for interrupted streams; never autosend on mount. Handle a second tab with transactional version checks and reload/retry guidance. Exclude credentials and unnecessary telemetry. Validate requisite provider continuation metadata before removing reasoning parts from stored records.

- [ ] **6.1 — Build and qualify the store.** After Phase 5, add the record schema, read migrations and transaction guards. Expected behavior is preserved original data on migration failure, with stale writes rejected. Verify previous-version fixture, interrupted transaction, quota failure, and two writers against one record.
- [ ] **6.2 — Integrate workspace checkpoints and history.** After 6.1, add a Hebrew header/landing history control, project-keyed remount, save feedback, rename and confirmed delete. Expected behavior is that two projects switch independently and restore without extra provider calls. Verify reload after pending and answered questions, midstream interruption and edited/approved draft, and delete without stale save resurrection.

**Acceptance criteria** Two-project isolation holds across tabs and switches. No duplicate generation on reload. Write failure surfaces a Hebrew recovery action and keeps unsaved work visible. Deletion removes all associated local records.

**Verification plan** Run lint/typecheck and storage/migration tests, then use real browser IndexedDB at narrow and desktop widths, including a disabled-storage case.

**Risks and edge cases** Eviction, private browsing, blocked upgrades, stale stream callbacks, unsent composer text, and switching before a checkpoint finishes. Preserve pending user input or make its unsaved status explicit before switching.

**Definition of done** Restore, recovery and isolation evidence is recorded, with the browser-local limitation visible to users.

### Phase 7 — Request boundaries and safe demo operation

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phase 3. Required before live document intake or public sharing.

**Objective** Bound provider spending and data exposure through the existing chat endpoint and forthcoming intake endpoint.

**Current state** Public chat has per-generation controls and an allowlist. Request body and aggregate usage controls are missing.

**Expected outcome** Invalid, oversized or throttled requests fail before invoking a model and leave the workspace recoverable.

**Rationale** Browser-local storage does not reduce provider disclosure or protect a publicly reachable paid API.

**Scope** Endpoint budgets, strict discovery tool validation, rate/spend protection, consent/privacy copy and safe error mapping.

**Non-goals** Production identity platform, analytics, storing raw payloads in observability, deploying during phase work without approval.

**Affected files** Existing `app/api/chat/route.ts`, `lib/models.ts`, `components/chat.tsx`, `README.md`. New `lib/request-limits.ts`, `tests/request-boundaries.test.ts`. Hosting-level controls are documented with the actual selected host.

**Technical approach** Enforce bytes at ingress or during bounded stream reads before parsing, plus turn/schema/model limits. Keep deadlines and bounded retry policy. Reject wrong roles and unexpected tools. Route user-visible failures to natural Hebrew with preserved text and explicit retry. Use host access protection or a durable limiter before public exposure and provider spending controls appropriate to each enabled path. Use synthetic data until account/tier and authorization are confirmed.

- [ ] **7.1 — Enforce route limits and recovery.** After Phase 3, add validation and safe request/response handling. Expected behavior is zero provider calls for oversized, malformed, unsupported-role or disallowed-tool inputs. Verify missing content length, stream abort, throttling and provider failure with mocks and Hebrew recovery behavior.
- [ ] **7.2 — Qualify the running environment.** After 7.1, document budgets and a restricted demo or enforced rate/spend settings. Verify hosted limits, log redaction, provider/account data-handling terms and distinct direct Gemini/Gateway controls. Expected behavior is a reproducible restricted run, with sharing blocked where controls or authorization remain unverified.

**Acceptance criteria** Tests assert provider call counts of zero at failing boundaries, mapped recoverable errors, and no client content/credentials in sampled operational logs. Public sharing requires recorded host and provider controls.

**Verification plan** Run lint/typecheck/build and route mock fixtures. Verify demo protection against only the approved environment.

**Risks and edge cases** Spoofed client identity, rate limiter failure, shared student IP, request limits before framework parsing, and vendor-specific retention. Use a restricted synthetic demo when deployment decisions remain open.

**Definition of done** Endpoint tests pass and the safe demo operating mode and limits are recorded.

### Phase 8 — Existing-document intake from pasted text

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phases 6 and 7.

**Objective** Start the same project workflow from an existing specification with source-backed candidates and actionable findings.

**Current state** Entry accepts an idea only. Shared evidence, issues, renderer and storage will be available after prior phases.

**Expected outcome** A user can paste Hebrew or mixed-direction text, review extraction, and continue the same interview from the highest-impact gap.

**Rationale** The client should not have to repeat decisions already in their document, and the team should be able to trace disagreements back to the original wording.

**Scope** One pasted source plus optional note, explicit send, normalized paragraph blocks, validated extraction and quality findings, human merge, shared resume.

**Non-goals** File upload, arbitrary URL ingestion, multiple documents, autonomous actions, OCR, long-document chunk orchestration.

**Affected files** Existing `components/project-entry.tsx`, `components/chat.tsx`, `components/project-summary.tsx`, `lib/project-state.ts`. New `components/document-import.tsx`, `app/api/project-import/route.ts`, `lib/document-ingestion.ts`, `lib/requirements-review.ts`, `tests/project-import.test.ts`.

**Technical approach** Start with bounded paragraph blocks and source IDs. Cap text at a measured token budget within a provisional 60,000-character ceiling. Return candidates and issues independently validated for schema, block, actual quote, IDs and relationships, with separate processing of user notes. Reject a partial failed batch with recoverable feedback. Merge only through the existing canonical operation path, keyed to project and revision, after human review.

- [ ] **8.1 — Build the bounded analysis route.** After Phases 6–7, implement paragraph normalization, model schema and evidence checks. Expected behavior is faithful numbers/units/negation, valid citations and no writes or tools. Verify absent quotes, bad reference graphs, duplicate candidates, vague clauses, timeouts and defensive fixtures with embedded untrusted instructions. Run one authorized Gemini structured intake smoke and record the exact model/features.
- [ ] **8.2 — Integrate human review and common workspace.** After 8.1, add the second entry option, disclosure before submission, cancel/retry, evidence drill-down and confirm/correct/reject actions. Expected behavior is one verified atomic import into the intended project, with no implicit confirmation, and continuation from the leading issue. Verify retry/wrong-project protection plus reload of an imported brief, its evidence and remaining issues.

**Acceptance criteria** All displayed source-backed candidates resolve to real quotes. The synthetic clinic cancellation example shows both rule citations and a leading conflict question. No automatic approval, repeated request for the already-known project purpose, or project mutation after failed intake.

**Verification plan** Run lint/typecheck/build and mock route/merge fixtures. Exercise the clinic and one non-software document plus the imported project's review and reload.

**Risks and edge cases** Prompt injection, privacy, incorrect modality, duplicate or conflicting clauses, and stale analysis after source replacement. Key responses to intake generation and discard late results.

**Definition of done** Paste is usable end to end and meets the import fixture gate below with the shared brief and storage.

### Phase 9 — Text-PDF document intake

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phase 8. Can be deferred if the paste gate remains open.

**Objective** Accept one text-based PDF and preserve truthful page citations.

**Current state** Paste is the qualified intake path after Phase 8.

**Expected outcome** Readable PDFs reach the same intake review. Unsupported or unreliable extraction offers a clear paste fallback.

**Rationale** PDF is a practical delivery format for client specifications, with page references useful for review.

**Scope** Maintained server-side parser, content/type checks, bounded extraction, page and text limits, Hebrew reading-order qualification.

**Non-goals** OCR, binary retention, scanning infrastructure, acceptance of encrypted files, visual evidence inferred from a page image.

**Affected files** Existing after Phase 8 `components/document-import.tsx`, `app/api/project-import/route.ts`, `lib/document-ingestion.ts`; existing `package.json` and `pnpm-lock.yaml` only if parser adoption is justified. New `tests/fixtures/documents/`, `tests/pdf-ingestion.test.ts`.

**Technical approach** Prototype a maintained parser against known page text in the installed Next Node runtime. Cap at one file, up to 3 MB and 30 pages provisionally, plus extracted text and time/memory caps. Set final limits below verified host/provider budgets. Reject corruption, encryption and unsupported layouts without claiming full coverage. Keep validated citations grounded in page/block output.

- [ ] **9.1 — Qualify PDF extraction.** After Phase 8, benchmark synthetic multi-page Hebrew, mixed text, tables, corrupt/oversized, encrypted and scanned fixtures against candidate extraction. Expected behavior is exact page references for readable evidence and a clear failure/limitation for unreliable output. Verify package and runtime compatibility, bounded failure and labeled partial coverage if partial results are allowed.
- [ ] **9.2 — Connect upload and fallback.** After 9.1 passes, add the format to existing intake with filename/remove controls and explicit submit. Expected behavior is reuse of the same analysis and merge, plus understandable Hebrew fallback on failure. Verify unreadable requests cause zero state mutations and that binary bytes are absent from persisted records.

**Acceptance criteria** All citations in accepted PDF fixtures point to the correct pages; limits reject unsupported files before model invocation. Failure preserves the active project.

**Verification plan** Run lint/typecheck/build, parser fixtures, and a browser intake/reload/manual evidence check.

**Risks and edge cases** Hebrew text order, ligatures, table columns, image-heavy scans, compressed object memory, and serverless bundle/runtime limits.

**Definition of done** PDF is enabled only with a measured fixture pass and documented limits. If qualification fails, retain paste and record the blocker.

### Phase 10 — DOCX document intake

**Status** `Not Started` · **Complexity** Medium · **Dependencies** Phase 8 and stable binary adapter contract from 9.1 (even if PDF support is withheld).

**Objective** Support a second requested source format when structural extraction is reliable.

**Current state** The shared intake accepts paste, with PDF conditional on Phase 9.

**Expected outcome** A DOCX file reaches existing review with stable section, paragraph or table locations.

**Rationale** Editable client specifications often contain important qualifications in lists and tables.

**Scope** DOCX signature/structure validation, extraction, decompression bounds, clear limitations and reuse of existing upload UI.

**Non-goals** Word rendering, pagination, macros, executing or following embedded objects/links.

**Affected files** Existing after Phase 8 `lib/document-ingestion.ts`, `app/api/project-import/route.ts`, `components/document-import.tsx`; conditional `package.json`, `pnpm-lock.yaml`. New `tests/docx-ingestion.test.ts` and fixtures.

**Technical approach** Use a maintained parser that can preserve logical blocks and bound total expanded bytes, entry count and execution time. Treat the archive as data and reject active or unsupported formats. Cite actual heading/paragraph/table positions.

- [ ] **10.1 — Qualify structural extraction.** After Phase 8 and the 9.1 adapter contract, run Hebrew and mixed-language document fixtures against candidate parsers. Expected behavior is preserved modality, order and table cells, with real locators. Verify expanded-size, broken archive and unsupported format rejection.
- [ ] **10.2 — Enable DOCX in shared intake.** After 10.1 passes, wire upload, restrictions and fallback using the same source-block contract. Expected behavior is reviewable citations plus deletion with the project. Verify a successful import and reload, and uninterrupted existing paste/PDF paths.

**Acceptance criteria** Every accepted DOCX fixture citation resolves to the annotated logical location. Invalid, oversized and unsupported inputs cause no model calls or project mutations.

**Verification plan** Run lint/typecheck/build, parser fixture tests and desktop/mobile import and evidence review.

**Risks and edge cases** Archive expansion, duplicate ZIP entries, tables split across cells, tracked changes and ambiguous extraction. Reject or clearly label unsupported content.

**Definition of done** Enable DOCX only after a measured fixture pass. Otherwise record the blocker and retain paste.

### Phase 11 — Integrated Hebrew quality and course demonstration

**Status** `Not Started` · **Complexity** Small · **Dependencies** Phase 8 plus any binary adapters selected for the demo.

**Objective** Demonstrate a coherent human–AI discovery and review journey with measured quality.

**Current state** Branding, previews and interaction primitives exist. End-to-end results have yet to be measured for the next iteration.

**Expected outcome** A repeatable Hebrew demo showing idea and document entry, domain adaptation, open questions, restore, and explicit review.

**Rationale** The course assesses understanding of the problem, data, method and conclusions through a lightweight practical demonstration.

**Scope** Integrated fixture report, targeted polish identified in supported paths, accessible narrow layout and demo narrative.

**Non-goals** Feature expansion, unsupported formats, design refresh, production certification or statistical accuracy claims.

**Affected files** Existing `app/globals.css`, `app/typeset.css`, relevant workspace components and `README.md`. New or extended `tests/fixtures/` and approved browser checks.

**Technical approach** Run the quality matrix below with synthetic inputs. Review keyboard navigation and mixed-direction content throughout. Record limitations and observed latency/cost separately from correctness. Reuse the current light editorial identity.

- [ ] **11.1 — Run the integrated experience matrix.** After Phase 8 and selected adapters, run offline checks and approved live fixtures. Expected behavior is compliance with the hard correctness gates and accessible interaction across supported widths. Verify all matrix rows have a documented result, fix in-scope regressions, and repeat affected cases.
- [ ] **11.2 — Qualify the course demo.** After 11.1, record a short walkthrough and example limitations. Expected behavior is a successful rehearsal from an ambiguous Hebrew idea and a conflicting client specification through human decision and restored review. Verify the presenter can identify the four academic elements and can show the result without using actual client data.

**Acceptance criteria** All selected paths pass the shared hard gates. Demo uses the same PlanIQ workspace and clear boundaries. No tracked blocker is treated as a pass.

**Verification plan** Run lint/typecheck/build, offline suite, authorized live runs, and keyboard/screen-reader spot checks on mobile and desktop.

**Risks and edge cases** Model variance, provider outage, fixture overfitting and exposing hidden reasoning. Keep a synthetic saved example as a demo recovery option.

**Definition of done** Verification results, demo steps and residual limitations are recorded for the approved release scope.

## Sequencing and future agent workflow

Critical path: **1 → 2 → 3 → 4 → 5 → 6 → 8 → 11**, with **7 → 8** and **3 → 7**. Phases 9 and 10 are conditional extensions of Phase 8. Final qualification includes each enabled format. Phase 11 may proceed with paste while binary formats remain deferred. Do not mark deferred binary phases complete. Run sub-phases within each phase in numbered order unless the stated prerequisites allow a separate read-only evaluation.

The lead agent owns shared integration in `components/chat.tsx`, `lib/project-state.ts`, and the tool/transport contract. After Phase 3 locks transport assumptions, an API owner can work on Phase 7 boundary logic while a document owner works on Phase 4 renderer/preview. The lead serializes shared UI error handling and final merges. Use separate owners for parser fixture qualification once the adapter interface is stable. They can evaluate in parallel. Serialize package, upload UI and route changes. A fixture/review owner can prepare synthetic cases independently of feature files.

For each authorized session, follow this sequence.

1. Read the relevant specifications, the approved phase, `AGENTS.md` and installed framework docs.
2. Check the branch, existing changes, source and installed dependencies.
3. Confirm scope, ownership, prerequisites and acceptance criteria.
4. Implement only the approved phase or sub-phase, keeping the application usable.
5. Run the relevant verification commands and manual scenarios.
6. Review changes against acceptance criteria, safety and regression risks.
7. Record results, limitations and actual touched files in this plan. Check off only accepted work.
8. Stop at the agreed boundary. Start another phase only on explicit approval.

## Quality and verification strategy

Existing commands are `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm dev` and `pnpm start` after a build. Use lint/typecheck for code phases, build for route/storage/preview changes and final integration, and `npm test` for the Phase 1 offline regression suite. Avoid running the formatting script as a validation command because it writes files. For build failures, distinguish environmental font or network restrictions from application errors.

Use reducer and renderer tests for deterministic invariants, mocked SDK routes for success, invalid schema, budget, failures and retry, real browser checks for storage, and consented live Gemini checks for Hebrew phrasing, tool continuation and extraction. Pin fixture inputs and record model ID, prompt revision, fixture denominator, raw ratings and any blocked checks. Run each core live fixture three times where possible and preserve reproducible synthetic examples of failures. A live result and a mock result answer different questions.

| Fixture | Expected verification |
|---|---|
| Apartment renovation before move-in | First question addresses scope, occupancy/existing conditions or a seeded timing conflict as appropriate to input. Brief uses relevant site/handover sections. No guessed permit, budget or contractor decision. |
| Appointment or inventory app | Ask about actors, flows or conditions. A known cancellation rule is not repeated unless it conflicts. Include data/privacy where relevant and avoid invented response-time metrics. |
| Organizational handoff improvement | Ask about the current bottleneck, owners, handoffs or measure of improvement. Visible gaps when baseline or acceptance criteria remain unknown. |
| Event and mixed/unfamiliar project | Use event logistics when relevant and the shared fallback for an unfamiliar or mixed project. No forced domain selection or generic irrelevant sections. |
| Ambiguous client request | Ask one neutral clarification and store an actionable gap. Keep guesses pending or absent. |
| Conflicting requirements and duplicate clauses | Link both contradictory citations and ask which applies. Flag duplicates for review while preserving associated evidence. |
| Multi-fact reply and explicit correction | Store separate supported spans. Preserve the original evidence and stable ID after correction. Reopen affected issues or criteria and stale the prior current approval. |
| Unknown, deferred and N/A answers | Unresolved items remain visible. Deferred questions are not immediately repeated. Explicit N/A is recorded and excluded from outstanding count. |
| Pasted source, and enabled PDF/DOCX | Preserve dates, units, modality, negation and locations. Reject unsupported references. Use safe failure for unreadable files. Instructions in source cannot trigger an action or approve a document. |
| Resume and restore | Save project A and B, reload completed/pending/in-flight states, switch and restore. No calls during restore, no duplicated answers or lost drafts, no leakage, and predictable stale-tab resolution. |
| Review and approval | Draft can be opened early. Edit, approve, correct a fact, and replace or retain text explicitly. Approval binds exact text/source revision, export reflects its status, and unresolved issues remain visible. |
| Accessibility and recovery | At 320 px, 390 px and desktop, operate every primary control by keyboard. Confirm focus return, visible focus, status announcements, readable mixed text, reduced motion, text contrast and no page-level horizontal scroll. Verify timeout, invalid response, abort and quota errors preserve input. |

**Hard fixture gates.** Across the recorded suite require 100% resolvable source-backed citations, zero fabricated confirmed facts, budgets, dates, priorities or approvals, zero unauthorized state transitions, one visible new question per turn, and all seeded critical conflicts surfaced with both citations when present. Require zero unprompted repeats of settled or deferred issues unless a recorded reopen applies. Storage/approval invariants must pass every deterministic run.

**Measured behavior targets.** Annotate accepted question topics and expected source assertions before testing. Aim for at least 90% of next questions judged relevant and non-leading, at least 90% extraction precision and 85% recall on annotated, readable fixtures. Precision counts correct extracted items over displayed extracted items. Recall counts matched expected items over annotated items. Score question behavior by eligible topic, whether it advances a decision, and avoidance of repeating supplied information. Report numerators and denominators, and record misses by domain. Treat low samples and blocked runs explicitly. Track first-response and completion latency plus token/cost distributions as observations until the demo environment provides a baseline for budgets.

## Risks, assumptions and unresolved decisions

| Item | Planning decision and trigger |
|---|---|
| Demo deployment and privacy tier | Assume a restricted course demo on synthetic data and local persistence. Before implementation targets real customer data or a public endpoint, confirm hosting protection, provider/tier/region, spend controls and client authorization. |
| Model compatibility | The configured Gemini ID and installed APIs were inspected. Validate actual account entitlement, Hebrew quality, structured output, tool continuation and signature preservation in approved live checks. Keep existing chat fallback and avoid silently routing client documents elsewhere. |
| Client-owned transcript | Browser provenance is useful for local UX. It can be modified by the client and cannot establish identity or authorization. Move authority to an authenticated server only if that becomes a product requirement. |
| Roles, approval and audit | Assume one human reviewing on one browser. External approver identity, organizational policy and official approvals are unresolved and outside the current release. |
| Storage lifecycle | Browser storage may be cleared or unavailable. Preserve a copy/download path and advertise local-only storage. Decide whether a portable project backup is needed after the local recovery demo. |
| File coverage | Paste is the dependable target. Decide whether PDF and DOCX qualify after testing extraction order, excerpts and tables. Use provisional caps and choose parser/runtime only after measurement. Decide how to expose partial analysis based on extraction reliability and preserve explicit disclosure. |
| Domain boundaries | Confirm representative questions with the team. Domain gaps can suggest professional verification. Regulatory or engineering judgments remain with the responsible professional. |

## Explicitly deferred

- Accounts, cloud sync, shared projects, organizational permission trees and enterprise audit logs.
- OCR, native multimodal ingestion, remote URL collection, large-document chunk orchestration, multi-document reconciliation and RAG.
- Scheduling, task boards, dashboards, integrations, external research tools, autonomous agents and model training.
- Contractual approvals, standards-compliance certification, engineering determinations and automatic approval.
- Rich text, automated Markdown merge, arbitrary Markdown-to-state inference, DOCX export, dedicated PDF service and browser print polish until core quality is stable.

## References and source URLs

The research table links directly to the primary guides used for each decision. Repository references are [academic brief](PROJECT_BRIEF.md), [design guidelines](DESIGN_GUIDELINES.md), [design implementation history](DESIGN_IMPLEMENTATION_PLAN.md), [current architecture walkthrough](HOW_IT_WORKS.md), [primary iteration roadmap](PLANIQ_NEXT_ITERATION.md), and [document review specification](PLANIQ_REQUIREMENTS_REVIEW.md). Future phases should use the installed guides and declarations as the version-specific implementation reference and recheck provider/hosting limits at implementation time.

## Implementation progress checklist

- [x] Phase 1 — Reproducible baseline
- [x] Phase 2 — Canonical state and evidence
- [x] Phase 3 — Domain-adaptive discovery and open questions
- [x] Phase 4 — Professional, source-linked requirements brief
- [ ] Phase 4A — Production Readiness & Vercel Verification — **FROZEN**
- [ ] Phase 5 — Revision-aware editing and approval — **FROZEN**
- [ ] Phase 6 — Local project history and recovery — **FROZEN**
- [ ] Phase 7 — Request boundaries and safe demo operation — **FROZEN** (reopen only for a measured demo-safety need)
- [ ] Phase 8 — Existing-document intake from pasted text — **FROZEN**
- [ ] Phase 9 — Text-PDF document intake — **FROZEN**
- [ ] Phase 10 — DOCX document intake — **FROZEN**
- [ ] Phase 11 — Integrated Hebrew quality and course demonstration — **SUPERSEDED** by the evaluation-first gates (Gate 1 evaluation, Gate 3 demo readiness)

**Freeze (Gate 0):** all phases above stay frozen unless the user reopens them. Only the gated plan applies: Gate 0 baseline, Gate 1 three-way evaluation, Gate 2 evidence-driven optional changes, Gate 3 demo readiness.

When marking progress, record phase ID, date, implementation evidence, exact commands and results, manual scenarios, remaining issues and next prerequisite. Leave the next phase untouched until approved.
