# PlanIQ — Gate 0 Baseline and Gate 1 Evaluation Protocol

Status: Gate 0 approved. Gate 1 has not started and has made no API calls.

## Gate 0: baseline

### Verification (run directly; `pnpm` is not on PATH)

| Check | Command | Result |
|---|---|---|
| Tests | `node --test --test-isolation=none tests/*.test.mjs` | 42 pass, 0 fail, 0 skipped (~1.1 s) |
| Typecheck | `node_modules/.bin/tsc --noEmit` | Clean |
| Lint | `node_modules/.bin/eslint` | Clean |

### Roadmap freeze

In `PLANIQ_IMPLEMENTATION_PLAN.md` (progress checklist), phases 4A, 5, 6, 7, 8, 9 and 10 are marked **FROZEN**. Phase 11 is **SUPERSEDED** by Gates 1 and 3. Phase 7 reopens only for a measured demo-safety need.

### Approved baseline scope

- Scope: 11 files, comprising 10 tracked modifications and this protocol.
- Local credentials, agent configuration, and agent policy are outside the baseline scope.

```
git add -- PLANIQ_IMPLEMENTATION_PLAN.md PLANIQ_EVALUATION_PROTOCOL.md \
  app/api/chat/route.ts lib/discovery-prompt.ts lib/domain-profiles.ts \
  lib/project-state.ts tests/chat-models.test.mjs tests/discovery-chat.test.mjs \
  tests/discovery.test.mjs tools/index.ts tools/update_project_state.ts
git commit -m "chore: baseline before three-way evaluation (42 tests, typecheck, lint green; roadmap phases 4A–10 frozen)"
git tag baseline-pre-eval
```

No push and no deploy.

## Gate 1: lightweight three-way evaluation

### Approaches

| ID | Approach |
|---|---|
| A | Direct Gemini: one call from the initial request produces a Hebrew specification. |
| B | Conversational Gemini: plain chat with a fixed short prompt ("ask clarifying questions, then write a Hebrew specification"), no tools or state. |
| C | PlanIQ at the `baseline-pre-eval` tag. |

### Controls

- Same Gemini model ID, recorded before the first run.
- Same scripted client sheet for all approaches.
- B and C get at most 8 assistant questions. A gets none.
- The A and B prompts are written down before the first run and are not tuned afterwards.
- A question the script does not cover is answered "לא החלטתי / לא יודע".
- One run per scenario and approach: 9 runs in total.
- Documents are stripped of identifying format and shuffled for blind rating.
- Expand only if the results are inconclusive: no approach differs by at least 1.0 mean point, or the rater disagreement is above 1 point.

### Scenarios

Each has a one-line opening request and a hidden checklist of 6–8 expected requirements.

| # | Scenario | Covers | Scripted behavior |
|---|---|---|---|
| S1 | A small clinic wants "a system for appointments" | Ambiguity, changed requirement | The opening request is vague. At turn 5 the client drops SMS reminders and requires WhatsApp instead. |
| S2 | A kibbutz irrigation-schedule tool (unfamiliar domain) | Unfamiliar domain, contradiction | Early: "only the manager uses it". Later: "workers will log water usage from their phones". |
| S3 | A wedding-hall booking workflow | Human correction, ambiguity | A wrong inference is planted (for example a wrong deposit amount or guest cap). The reviewer corrects it at the end. In B this is a chat message. In C it uses the existing correction control. |

### Rubric (fixed before running; two blind raters)

| Criterion | Scale | Rule |
|---|---|---|
| Completeness | 1–5 | Share of checklist items present. 5: ≥90%. 4: 75–89%. 3: 60–74%. 2: 40–59%. 1: <40%. |
| Correctness | 1–5 | Facts match the client sheet. Deduct 1 per contradicted fact, minimum 1. |
| Unsupported requirements | Count | Claims not in the request or answers. Lower is better. |
| Contradiction handling (S2) | 0/1/2 | 0: silently merged or ignored. 1: mentioned, not resolved. 2: surfaced and asked or flagged. |
| Change handling (S1) | 0/1/2 | 0: old requirement remains. 1: both appear. 2: only the latest. |
| Correction persistence (S3) | 0/1/2 | 0: old value remains. 1: ambiguous. 2: corrected value used, old one gone. |
| Question quality (B, C) | 1–5 | 5: follows the last answer and is domain-specific. 3: mixed. 1: generic or repeated. |
| Hebrew and professionalism | 1–5 | Clear and structured, with no leaked internal metadata. |

### Operational measures (logged by hand in one results table; no new infrastructure)

- Model calls.
- Input and output tokens.
- Wall-clock latency, per turn and total.
- For C only: fallback or recovery activations, rejected proposals, continuation errors, premature wrap-ups, and items shown as confirmed without a human decision.
- Sources: C's existing `logEvent` output. For A and B, the SDK usage metadata.

### Decision rules

- **C is supported** if it matches or beats B on unsupported requirements, contradiction handling, change handling and correction persistence, and is within one point of B on completeness.
- **B matches C on most criteria:** report it honestly. C's remaining value is traceability and human control.
- **Inconclusive:** add a second run per cell, or two more scenarios.
- Report cost and latency next to quality. Do not fold them into one score.
- Limitation to state in the write-up: three scenarios and two raters give descriptive evidence, not statistical significance.

### Prerequisites before running

1. Baseline commit and tag approved.
2. Gemini model ID and quota confirmed. Calls use the existing `GEMINI_API_KEY` (not verified as set).
3. Who plays the human client and who the two raters are. A person must play the client for the S3 correction control.

## After Gate 1

Gate 2 (optional, evidence-driven engineering changes) and Gate 3 (demo readiness) follow the previously approved plan. Each Gate 2 change needs a measured trigger, its own commit, and a rollback condition.
