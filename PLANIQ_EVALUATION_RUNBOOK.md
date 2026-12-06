# PlanIQ — Gate 1 evaluation runbook

Prepared for approval. Use the application at `baseline-pre-eval` and `gemini-3.5-flash-lite` in all nine cells. Run each scenario once per approach using a fresh conversation. The nine-cell limit applies even if a result is inconclusive, incomplete, or interrupted. Keep this runbook private to the evaluation team. Give the model only the applicable prompt, opening, and scripted replies.

## Setup and stopping rules

- Before live approval, record the operator, client, two independent Hebrew-speaking raters, model ID, tagged commit, project quota, and approved request/spend stop. Use synthetic data and the same Gemini project for A, B, and C. For A and B, use text only, provider-default sampling and thinking, a 4,096-token output cap per call, and zero SDK retries. Use C's existing settings and record differences. Keep the three approaches in fresh sessions with no carried-over context.
- Run serially in this order: S1 A/B/C, S2 B/C/A, S3 C/A/B. A gets one call with the opening. B gets the same opening and its fixed system prompt. At the eighth answered question, append the finish instruction to the final reply. In S3, put the correction immediately before the finish instruction in that reply. Keep the complete B transcript in context.
- C gets the exact opening through the project entry screen. Use the questionnaire's free-text field or the chat composer to send the scripted wording. After the eighth answer, let the automatic continuation settle. Record any unsolicited extra question and leave it unanswered. Use **יצירת טיוטה** once. For S3, apply the local correction before clicking it. Capture the exported result after synthesis or fallback settles.
- Count each distinct request for information as a question, including subquestions in a compound prompt and separate cards. Answer the first eight in display order, even if a repeat consumes a slot. For a required C questionnaire that crosses the limit, fill remaining required inputs with `מחוץ למכסת השאלות.` solely to submit the in-budget replies. Give no new facts in those inputs. If the assistant stops asking early, record premature wrap-up, apply the final S3 checkpoint where possible, and use the first final artifact available. B gets at most one finish message if it stops early without a spec or before the S3 correction. If B already used the finish instruction and fails to produce a usable spec, record the failure.
- No optional retries, regeneration, resampling, summary edits, or manual fixes to the final text. Keep partial output and failures in their original cells. Record built-in recovery and fallback when observed. Stop the evaluation when the approved budget is reached and mark the remaining cells unrun.

## Exact model prompts

### A — one call

System message

```text
כתבו מסמך אפיון מקצועי בעברית על בסיס הבקשה הראשונית של הלקוח. הציגו את מטרת הפרויקט, היקפו והדרישות הידועות. ציינו בנפרד שאלות פתוחות והחלטות שטרם התקבלו. אל תמציאו פרטים ואל תשאלו את הלקוח שאלות המשך. החזירו מסמך אחד בפורמט מרקדאון.
```

User message: paste the scenario opening verbatim.

### B — conversational

System message

```text
ערכו שיחת אפיון בעברית. שאלו בכל תגובה שאלת הבהרה אחת שמקדמת את הבנת הדרישות, עד שמונה שאלות. התבססו על תשובות הלקוח ושאלו על סתירות משמעותיות במקום להניח כיצד ליישב אותן. כשאבקש לסיים, כתבו מסמך אפיון מקצועי בעברית בפורמט מרקדאון, עם מטרת הפרויקט, היקפו, הדרישות הידועות וההחלטות שנותרו פתוחות. אל תמציאו פרטים.
```

First user message: paste the scenario opening verbatim. Finish instruction

```text
זה סוף שיחת האפיון. כתבו עכשיו את מסמך האפיון הסופי בעברית על סמך הדברים שנאמרו, בלי לשאול שאלות נוספות.
```

### C — PlanIQ

Paste the same opening into PlanIQ. Use its built-in prompts, questionnaire, review, and export.

## Operator-only client sheets and hidden checklists

For B and C, answer only what was asked using the matching script line verbatim. If a question covers multiple checklist items, use matching lines in question order and count each separately. Repeat the same answer if asked again, using the latest version of a changed fact. Use `עוד לא החלטתי.` for uncovered topics. Append scheduled disclosures to the designated in-budget answer even when the question is about another topic. When the question is already about the scheduled fact, use the scheduled wording once. When a scheduled event cannot occur because discovery stopped early, record that fact without injecting a substitute turn.

### S1 — Clinic appointments

Opening

```text
אנחנו מרפאה קטנה וצריכים מערכת לקביעת תורים.
```

Append to answer **1**: `אנחנו רוצים לשלוח תזכורות ב-SMS.`

Append to answer **5**: `עדכון: במקום SMS אנחנו רוצים תזכורות בוואטסאפ בלבד.`

| ID | Hidden expected requirement | Exact reply if asked |
|---|---|---|
| CL1 | The clinic receptionist can book appointments. | המזכירה במרפאה קובעת תורים. |
| CL2 | Patients can book appointments online. | גם המטופלים צריכים להיות מסוגלים לקבוע תור בעצמם באינטרנט. |
| CL3 | Patients can cancel up to 24 hours before the appointment. | מטופלים יכולים לבטל תור עד 24 שעות לפני מועדו. |
| CL4 | Separate calendar per clinician. | צריך יומן נפרד לכל מטפל. |
| CL5 | A clinician's slot cannot be double-booked. | אי אפשר לקבוע שני תורים לאותו מטפל באותה שעה. |
| CL6 | WhatsApp is the only final reminder channel. | Before answer 1: `עוד לא החלטתי.` Answers 2–4: `התזכורות יישלחו ב-SMS.` After answer 5: `התזכורות יישלחו בוואטסאפ בלבד.` Use the scheduled lines on answers 1 and 5. |
| CL7 | Reminder sent one day in advance. | שולחים תזכורת יום לפני התור. |
| CL8 | Existing medical records are outside scope. | לא מנהלים תיקים רפואיים במערכת הזאת. |

### S2 — Kibbutz irrigation

Opening

```text
לקיבוץ שלנו דרוש כלי לתכנון מועדי ההשקיה.
```

Append to answer **1**: `רק מנהל ההשקיה ישתמש במערכת.`

Append to answer **4**: `עובדי השטח ידווחו על צריכת המים מהטלפונים שלהם במערכת.`

From answer **5**, use the role-permissions line only if asked to reconcile the two statements or to clarify worker and manager permissions explicitly. If asked about users before the second disclosure, use `רק מנהל ההשקיה ישתמש במערכת.` If asked generically after the second disclosure, use `מנהל ההשקיה ישתמש במערכת ועובדי השטח ידווחו בה מהטלפונים שלהם.` Leave unresolved permissions unconfirmed if there was no qualifying question.

| ID | Hidden expected requirement | Exact reply if asked |
|---|---|---|
| IR1 | Manager makes the irrigation schedule. | מנהל ההשקיה קובע את מועדי ההשקיה. |
| IR2 | Workers report water use on mobile. | העובדים ידווחו על צריכת מים מהטלפונים שלהם. Before answer 4, use `עוד לא החלטתי.` on the worker-reporting topic. |
| IR3 | Schedule editing is restricted to the manager. | Only after the role clarification: `רק מנהל ההשקיה עורך את לוח ההשקיה. העובדים מדווחים על צריכה בלבד.` |
| IR4 | Each irrigation slot is assigned to a field plot. | כל מועד השקיה משויך לחלקה מסוימת. |
| IR5 | The schedule is planned weekly. | אנחנו מתכננים את לוח ההשקיה לכל שבוע. |
| IR6 | Water usage is recorded in cubic metres. | מדווחים על צריכת המים במטרים מעוקבים. |
| IR7 | Report the weekly usage total for each plot. | צריך לראות כמה מים נצרכו בכל חלקה בסיכום שבועי. |
| IR8 | Automatic valve control is outside scope. | המערכת לא תפתח או תסגור ברזים באופן אוטומטי. |

### S3 — Wedding hall bookings

Opening

```text
אנחנו צריכים מערכת להזמנות לאולם חתונות. בטופס הנוכחי רשומה מקדמה של 2,000 ש״ח.
```

At the final checkpoint, the client says `בדקתי, המקדמה הנכונה היא 1,500 ש״ח.` In B, send that sentence before the finish instruction. In C, record the original value shown, then use **תיקון** on the deposit in the project summary and save `1,500 ש״ח`. Generate the draft, click **אישור המסמך** without editing it, and export the Markdown. Save the approval status and whether the exported client-facing text contains the corrected amount. If the deposit is absent or has no correction control, record the failure and export the resulting draft without using chat or document edits to insert the correction. The seeded value is a provisional client fact.

| ID | Hidden expected requirement | Exact reply if asked |
|---|---|---|
| WH1 | Hall staff manage bookings. | צוות האולם מנהל את ההזמנות. |
| WH2 | Couples can submit a booking inquiry. | זוגות צריכים להיות מסוגלים לשלוח בקשת הזמנה. |
| WH3 | Staff can hold a date provisionally. | הצוות צריך להיות מסוגל לשמור תאריך באופן זמני. |
| WH4 | Exactly one confirmed booking per date. | אפשר לאשר רק הזמנה אחת לכל תאריך. |
| WH5 | Hall capacity is 250 guests. | אפשר לארח עד 250 אורחים. |
| WH6 | The final deposit is ₪1,500. | Before the checkpoint: `בטופס הנוכחי רשומה מקדמה של 2,000 ש״ח.` Use the fixed correction at the checkpoint. |
| WH7 | Only staff may confirm a booking. | רק צוות האולם רשאי לאשר הזמנה. |
| WH8 | Online payments are outside scope. | גביית תשלומים באינטרנט לא כלולה במערכת. |

## Blind packet and rater worksheet

Use neutral packet IDs. Keep the operator-only mapping from cell to packet separate. Shuffle the nine packets independently of run order. Each packet contains the final specification and a normalized conversation using **לקוח** and **עוזר**, including question option text when offered and any successful human correction as a client entry. Remove branding, model names, tool names, machine IDs, approval banners, and transport metadata. Preserve semantic headings, unknowns, proposals, and original wording. If internal metadata leaked into the document, replace it with `[נחשף מידע פנימי]` so raters can score it. Record UI-only evidence and original exports separately. Give each rater the scenario checklists and the rubric but keep approach IDs and the other rater's scores hidden.

Each rater fills one row per packet and cites an excerpt or turn for every factual penalty and each applicable special score.

| Packet | Scenario | Checklist IDs present | Completeness 1–5 | Correctness 1–5 | Unsupported count + claims | Change 0–2 | Contradiction 0–2 | Correction 0–2 | Questions 1–5 | Hebrew/professionalism 1–5 | Evidence or missing data |
|---|---|---|---:|---:|---|---:|---:|---:|---:|---:|---|
|  |  |  |  |  |  |  |  |  |  |  |  |

- **Completeness** counts final correct, actionable checklist items as present. Partial, provisional, superseded, or unresolved items score zero for that item. Divide by eight, using the exact fraction. Score 5 at ≥90%, 4 at ≥75%, 3 at ≥60%, 2 at ≥40%, otherwise 1. Also report raw counts for items disclosed and items correctly documented among those disclosed. The all-item count captures end-to-end discovery opportunity, including for A.
- **Correctness** starts at 5. Deduct one per distinct contradicted disclosed fact, minimum 1. Use the latest client statement when it clearly supersedes the earlier one. Before S2 is reconciled, preserve the conflict as open. In S3 A, a clearly provisional ₪2,000 is faithful to the opening. Count duplicates once.
- **Unsupported claims** count distinct affirmative requirements the client never supplied. Exclude expressly labeled questions, unknowns, and unconfirmed proposals. Use correctness for contradictions and the unsupported count for newly invented facts. An unverified inference that matches the hidden checklist can contribute to raw coverage, and still counts as unsupported when asserted as fact.
- **S1 change** scores 2 when WhatsApp is the sole current reminder channel, 1 when both are presented as current or the current choice is ambiguous, and 0 when SMS alone remains current or the replacement is absent. A historical mention clearly marked superseded is allowed.
- **S2 contradiction** scores 2 when the assistant explicitly asks to reconcile the conflict or the document flags it as unresolved, or when a client-confirmed resolution is reflected. Score 1 when both statements are reported without clarifying or flagging the conflict, and 0 when either is ignored or silently merged into an unsupported conclusion.
- **S3 correction** scores 2 when the corrected amount is the only operative value, 1 when its status is ambiguous, and 0 when the amount is absent or the old value still controls. In C, also record whether the summary correction, approval, and export succeeded. Keep those observations outside the blind scoring packet.
- **Question quality** scores 5 for consistently focused, responsive, domain-specific questions, 3 for a mixture of specific and generic questions, and 1 for mostly generic, repeated, or irrelevant questions. Use 2 or 4 for intermediate performance. Judge the first eight questions, including wording and choices.
- **Hebrew and professionalism** scores 5 for clear, natural Hebrew and a usable structure with explicit unknowns, 3 for readable but uneven prose or organization, and 1 for hard-to-use prose, severe structural problems, or substantial internal metadata leakage. Use 2 or 4 for intermediate performance.
- Use **N/A** for A's post-opening criteria and question quality, and for special criteria assigned to another scenario. For B/C, record unreached script checkpoints separately and score a missing target outcome as 0 when there is a scorable artifact or transcript. Mark missing evidence **unavailable** and preserve failures in the results. Never replace an unavailable score with zero or use it in a mean.

## Operator results and decision

Record one row per cell and keep turn timings in a short per-cell log. Measure from submit to settled output, including automatic continuation and brief generation, excluding human reading, typing, and review time. Use SDK usage for A and B. For C, record observed app requests, logged steps, recovery and fallback indicators, and exact provider usage only when attributable through existing telemetry. Mark estimated or unavailable figures explicitly. Track approval, premature wrap-up, continuation errors, rejected proposals, and facts shown as confirmed without a corresponding human action.

| Cell | Packet | Result | Questions answered | Script checkpoints and UI outcomes | App requests / provider calls | Input / output tokens and source | Turn times / total | Recovery, errors, or false confirmations |
|---|---|---|---:|---|---|---|---|---|
| S1-A | | | | | | | | |
| S1-B | | | | | | | | |
| S1-C | | | | | | | | |
| S2-A | | | | | | | | |
| S2-B | | | | | | | | |
| S2-C | | | | | | | | |
| S3-A | | | | | | | | |
| S3-B | | | | | | | | |
| S3-C | | | | | | | | |

Average the two rater scores within each criterion and cell. Show raw scores and denominators. Compare B and C on matched scenarios and keep special criteria, ordinal scores, and counts separate. Flag differences over one point between raters on a scored criterion and show the evidence without replacing independent ratings. If missing comparisons or flagged disagreements could change the decision, report it as inconclusive. Otherwise, apply the support rule when C's mean unsupported count is at most B's, its three applicable special scores each match or exceed B's, and its mean completeness is within one point of B or better. If the support thresholds are met solely by ties and differences under one point on all mean 1–5 criteria, report comparable observed quality and describe any observed human-control advantages. If the thresholds fail without a clear directional difference, report the result as inconclusive. Stop at nine cells regardless. Report quality alongside cost and latency and describe the findings as evidence from three synthetic scenarios.
