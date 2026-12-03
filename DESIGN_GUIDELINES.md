# Design Guidelines — AI-Assisted Project Planning

> Visual identity, UI/UX specification, and implementation guidance for the Hebrew-first MVP.
>
> Companion to [PROJECT_BRIEF.md](./PROJECT_BRIEF.md). This document defines how the product should look and feel; the project brief defines what it should do.

## 1. Design objective

Build a web application that feels like a natural continuation of our academic presentation, not a generic AI chatbot or an unrelated SaaS dashboard. The visual identity should express the central idea of the project: **turning vague requests into clear, structured requirements through human–AI collaboration.**

The interface should be confident, focused, professional, approachable, and easy to use in Hebrew. Design for a lightweight, demonstrable MVP, not an enterprise project management platform.

**Design keywords:** bold editorial typography, warm paper-like background, black ink, controlled red accents, geometric abstraction, generous whitespace, clear hierarchy, and purposeful structure.

## 2. Visual references and source fidelity

The original Canva reference is the **Black Red and Off White Bold Typographic AI Jobs Question Presentation**. Its visible template style identifies Helvetica World as the typeface. Our project overview slide adapts this visual language with a bold black/red headline, an abstract circular logo, fine horizontal rules, large step numbers, and a small question-mark/stacked-lines motif.

Reference screenshots examined for this specification:

- `image(20261122-155114).png` — original Canva template reference.
- `image(20261122-162842).png` — earlier project overview slide.
- `image(20261202-150417).png` — updated project overview slide and main visual reference.

These screenshots show the English design iteration, not the final Hebrew presentation. Use them as the visual source of truth unless updated presentation assets become available. The Hebrew font, spacing scale, component states, and layouts below are proposed digital adaptations, not claims about exact Canva settings. The palette is sampled from the presentation screenshots, not guessed from a generic red/beige theme.

### Design translation

| Presentation element | Application equivalent |
| --- | --- |
| Oversized black/red headline | Strong landing-page title with one meaningful red phrase |
| Warm off-white canvas | Main application background |
| Abstract circular logo | Compact brand mark in the application header |
| Small red section headings | Step labels and section identifiers |
| Large numbered process steps | Discovery stages and question numbers |
| Fine horizontal rules | Dividers between content sections and project fields |
| Question marks and ordered lines | Motif representing ambiguity becoming clarity |
| Spacious editorial composition | Restrained layout with clear alignment and breathing room |

Do not reproduce the slide as a fixed-size canvas inside the application. Preserve its identity while designing a responsive, functional web interface. Do not reuse the Canva template's stock photograph or unrelated Public Press branding.

## 3. Color palette

### Core colors sampled from the slides

| Token | Hex | Role |
| --- | --- | --- |
| `canvas` | `#F0E9DE` | Warm off-white background; the dominant color |
| `ink` | `#000000` | Headlines, body text, icons, and primary structural elements |
| `brand-red` | `#D90000` | Brand accents, meaningful emphasis, active elements, and primary actions |

The exact pixel values come from the dominant solid colors of the slide screenshots. Earlier planning used approximate values (`#EEE8DC`, `#DF0000`); use the sampled values above for closer visual consistency.

### Supporting UI colors — proposed

| Token | Hex | Role |
| --- | --- | --- |
| `surface` | `#F8F4ED` | Input areas, document preview, selected panels |
| `surface-hover` | `#E8DFD2` | Subtle neutral hover or selection background |
| `muted-ink` | `#5E584F` | Secondary text and helper descriptions |
| `divider` | `#BDB4A7` | Decorative rules and nonessential section separators |
| `control-border` | `#8B847A` | Visible form-control boundaries |
| `red-text` | `#B80000` | Small red labels or links on the warm background |
| `red-hover` | `#B80000` | Primary button hover/pressed state |
| `on-accent` | `#FFFFFF` | Text and icons on solid red buttons |
| `subtle-red` | `#F8DEDA` | Optional restrained background for errors or an important clarification |

### Usage rules

- Let the warm canvas dominate. Most text and icons are black; red should remain a selective emphasis, not the color of every element.
- Use a black/red headline treatment on the landing page and selected stage headings. Avoid rainbow accents, blue default links, purple AI glows, and colorful gradients.
- Red is a brand color, not automatically a warning. Pair errors with explicit Hebrew messages and an error icon so their meaning is unambiguous.
- Use text and icons to indicate field statuses; avoid adding a full green/yellow/red dashboard palette. A confirmed item can use a black checkmark and `אושר`; an open question can use a question mark and `טרם הוגדר`.
- Accessibility: `#D90000` on `#F0E9DE` has an approximate contrast ratio of 4.41:1, slightly below 4.5:1 for normal-sized text. Use `#B80000` for small red text, or reserve the sampled red for large bold text and visual accents. White text on sampled red has approximately 5.32:1 contrast. Recheck actual rendered states, including hover and focus, against WCAG AA targets.
- Do not use the decorative divider color as the only indicator of interactive boundaries. Use a stronger control border or other visible affordance.
- Light theme only for the initial MVP. If the upstream template includes a theme toggle, hide or disable it until a deliberate dark-theme design is defined.

## 4. Typography

### Primary typeface: Heebo

Use **Heebo** as the proposed Hebrew-first typeface. Its clean sans-serif forms and heavy weights make it a suitable digital interpretation of the bold Helvetica-style typography in the presentation. It also supports Latin characters for mixed Hebrew/English content. Use an available open-font distribution; confirm the font license and keep any required notices when self-hosting. Do not depend on a paid Canva font or redistribute proprietary Helvetica World font files.

Recommended stack:

```css
font-family: var(--font-heebo), Heebo, Arial, sans-serif;
```

If the font cannot be loaded, keep a readable Hebrew fallback. Rubik is an alternative if the team decides it better matches the final Hebrew slide design. Do not mix several font families for decoration.

### Type scale

| Style | Desktop | Mobile | Weight | Line height |
| --- | --- | --- | --- | --- |
| Landing hero | 56–72px | 36–42px | 900 | 1.12–1.2 |
| Page title | 32–40px | 28–32px | 800–900 | 1.2 |
| Section heading | 22–26px | 20–24px | 700–800 | 1.3 |
| Current AI question | 22–28px | 20–24px | 700 | 1.4 |
| Body and chat | 16px | 16px | 400–500 | 1.55–1.65 |
| Buttons and input labels | 15–16px | 15–16px | 600–700 | 1.4 |
| Metadata and secondary labels | 13–14px | 13–14px | 500–600 | 1.45 |
| Decorative stage numbers | 44–64px | 32–44px | 900 | 1.05 |

- Use large, confident headings with an intentionally short red phrase. Avoid forcing a huge heading into dense working screens.
- The English slides use uppercase and italic emphasis. Hebrew has no uppercase; translate the visual effect through weight, scale, and color. Do not apply aggressive letter spacing, artificial italic styling, or cramped tracking to Hebrew.
- Keep paragraphs easy to scan. Avoid all-bold body text, long walls of copy, or excessively small captions.
- Use tabular numerals where useful for step numbers, budgets, and comparable values. Allow Hebrew titles and AI messages to wrap naturally.

## 5. Logo, icons, and graphic motifs

### Brand mark

Reuse the project's existing circular black logo with its curved negative-space form and red dot. Do not substitute the Canva template's original brand mark, add a new robot mascot, or invent a different visual identity.

Prefer the original transparent PNG or vector asset if the team can provide it. The screenshot confirms the appearance of the mark but does not provide a verified standalone source file. Do not embed a cropped screenshot as a final production logo; use a temporary neutral placeholder if necessary until the original asset is available.

- Header logo: approximately 36–44px on desktop, 32–36px on mobile.
- Landing-page decorative use: 64–96px if appropriate, with enough surrounding whitespace.
- Preserve the original proportions and contrast. Do not stretch, recolor, add shadows, or place it in a glossy badge.

### Supporting graphics

The project already has conceptual transparent-background graphics associated with the presentation. If supplied to the repository, use them selectively:

- `minimal_speech_bubble_with_red_accent.png` — initial client request.
- `ai_analysis_flow_diagram.png` — AI analysis and clarification.
- `checklist_document_with_reviewer_icon.png` — structured requirements and human review.
- `question_marks_to_clear_structure.png` — ambiguity turning into order.

These are optional assets, not required UI controls. Inspect transparency, cropping, readability, and red color consistency before shipping. Prefer a single meaningful motif on the landing screen or in an empty state, not an illustration next to every message. Decorative assets must have empty alternative text; meaningful graphics need concise Hebrew descriptions.

### Functional iconography

Use the existing shadcn template's icon system where practical (e.g., Lucide). Keep icons consistent: simple monochrome outlines, approximately 18–24px, with a coherent stroke weight. Use the red accent only for important active states or meaningful details. Common actions include send, edit, check, copy, download, new project, and back. Always label ambiguous controls and mirror directional icons when appropriate for RTL.

## 6. Layout and spatial system

The visual hierarchy should be editorial, not a collection of floating cards.

- Use an 8px-based spacing rhythm: `4, 8, 12, 16, 24, 32, 48, 64` px.
- Main content max width: approximately 1280px; center it with responsive inline padding (16px mobile, 24px tablet, 40px desktop).
- Landing content max width: approximately 720px, right-aligned within the central composition.
- Discovery workspace: two columns on wide screens, approximately 60% conversation and 40% project summary. In RTL, place the main conversation on the right and summary on the left.
- Use a 24–40px desktop gap, a vertical divider when helpful, and clear section headings. Let the content, rather than a thick card border, define groups.
- Use 6–8px corner radii for buttons, inputs, and panels; use pill shapes only for compact example chips or status indicators. Avoid excessive rounding.
- Prefer no elevation or a minimal functional shadow for overlays. Do not add heavy shadows, glassmorphism, neon highlights, or gradients.
- For small screens, stack content and make the summary accessible through a clear button or collapsible panel. Avoid horizontal overflow and fixed-width columns. Keep the conversation composer accessible without covering messages; account for mobile keyboard and safe-area insets.
- Preserve the slide's numbered stages but do not reproduce its diagonal layout literally. Use a compact, accessible step indicator: `01 קלט` → `02 בירור` → `03 סיכום`. Use proper RTL visual order (right to left). This indicates process stage, not a fabricated percentage of requirement completeness.

## 7. Screen-by-screen design

### 7.1 Landing screen — describe a project

This is the first thing a user sees. Make it feel like the opening slide of the presentation.

- Compact header with the original logo, a concise Hebrew product descriptor, and a `פרויקט חדש` action only when relevant.
- A large black/red headline, right-aligned. Proposed two-line copy:
  - Black: **מבקשות כלליות**
  - Red: **לדרישות ברורות.**
- A short explanatory sentence: `ספרו לנו איזה פרויקט אתם מתכננים, ונעזור לכם להגדיר אותו באמצעות שאלות מותאמות.`
- One prominent free-text input or textarea labeled `איזה פרויקט תרצו לתכנן?`.
- Placeholder: `לדוגמה: בניית בית פרטי, פיתוח אפליקציה או שיפור תהליך בארגון`.
- Primary red action: `בואו נתחיל`.
- Optional understated example chips: `בנייה`, `פיתוח אפליקציה`, `הפקת אירוע`, `שיפור תהליך בארגון`. Clicking a chip should populate the editable input, not lock the user into a fixed category.
- Optional compact ambiguity-to-clarity graphic in the available whitespace on desktop. Do not place it behind text or inside the main input.

Do not require a signup, a fixed domain selection, or a multi-step form before the first interaction for the MVP. A blank input must not start the discovery session; show a concise Hebrew validation message when necessary.

### 7.2 Discovery workspace — adaptive AI conversation

Treat this screen as a guided project interview, not an endless generic chat feed.

**Right/main area:**

- A project title and small domain label, with an editable domain if clarification is needed.
- A stage label (for example `02 / בירור והגדרת דרישות`).
- Make the current AI question the strongest element within the conversation, clearly identified as an AI question. Use a subtle separator or a light surface rather than a colored speech bubble for every message.
- Differentiate user answers with a light neutral surface and a clear `התשובה שלכם` label. Keep the message order and attribution accessible to screen readers.
- Use interactive question controls only when they make sense: radio choices for mutually exclusive answers, checkboxes for multiple selections, and editable free-text answers for nuanced responses.
- Provide `לא יודע/ת כרגע`, `לא רלוונטי` or `תשובה אחרת` when appropriate. A skipped question is unresolved or not applicable; it is not a confirmed answer.
- Keep the input composer simple: text input, a clearly labeled send action, and contextual guidance if necessary. Support keyboard submission without breaking multiline Hebrew input.
- While processing, show `מנתחים את התשובה…` or `מכינים את השאלה הבאה…` only for the corresponding real operation. Do not show artificial progress or imply background work when none is happening.
- On error, preserve the user's text and previous answers; provide a Hebrew retry action.

**Left/supporting area:**

- Heading: `הגדרת הפרויקט` or `המידע שנאסף`.
- Show the current domain, project goals, scope, relevant requirements, constraints, and open questions as a simple vertical list divided by fine rules.
- Render domain-specific categories dynamically. For example, construction may include permits and site details; app development may include users and integrations. Do not force unrelated categories into the summary.
- Clearly distinguish confirmed values, missing information, proposed assumptions, and not-applicable items. Provide an edit affordance where a user can correct a value.
- Prefer counts such as `3 נושאים פתוחים` over percentage progress bars. Only display counts derived from actual application state.
- Keep the panel calm: use bold titles, small red section labels, and black text with muted descriptions. It should look like an evolving project document, not an analytics dashboard.

On mobile, expose the summary with a clearly labeled `הצגת סיכום הפרויקט` action and return focus to that control after the panel closes.

### 7.3 Review and output screen

The final screen should feel like the transition from ambiguity to order: a clean, readable Hebrew document.

- Heading: `מסמך הגדרת הפרויקט`.
- Clearly label the initial result `טיוטה לבדיקה`.
- Organize the content with headings, numbered sections where useful, consistent spacing, and fine horizontal rules.
- Show open questions and unconfirmed assumptions in a separate visible section. Never hide unresolved issues for the sake of a polished result.
- Allow the user to edit the content or return to the conversation.
- Primary actions should be context-sensitive: `אישור המסמך` after review, `העתקת המסמך` or `הורדה כ-Markdown` for export. Keep destructive actions secondary and explicitly labeled.
- Approval must require explicit human action; it must not mean that the AI has certified the project or that every professional requirement is complete. Material edits should return an approved document to review.
- Use a document-oriented, uncluttered layout with no decorative chat elements in the exported content. If print support is implemented, use white paper, black text, and a readable RTL structure.

## 8. Component design rules

| Component | Visual treatment | Behavior |
| --- | --- | --- |
| Primary button | Solid brand red, white label, 6–8px radius | One main action per context, loading and disabled states |
| Secondary button | Transparent or neutral surface, black text, visible outline | Back, edit, copy, skip, and other supporting actions |
| Text field | Warm surface, visible neutral outline, right-aligned text | Explicit label, visible focus, preserved input, Hebrew validation |
| Choice chip | Thin outline, restrained padding | Selected state combines red border/mark with a visible check or text state |
| Section label | Small bold accessible red text | Concise Hebrew heading, not a decorative badge |
| Status label | Plain text plus icon | Distinguish confirmed, missing, proposed, and not applicable without color alone |
| Separator | Fine neutral horizontal or vertical rule | Visual hierarchy only; not a substitute for an input border |
| AI message | Clear label, ink text, neutral canvas or surface | Render actual response; no unnecessary avatar or animated AI glow |
| Error message | Accessible red text and icon | Explain the issue and recovery action in Hebrew |
| Dialog / drawer | Warm surface and black heading | Accessible focus management, Escape support, RTL placement |

All interactive elements need visible keyboard focus. Buttons should have comfortable hit areas (prefer at least 44×44px where possible), and labels must not be replaced by placeholder text alone. Use motion sparingly: short 120–180ms state transitions, no decorative looping animations, and support reduced-motion preferences.

## 9. Hebrew-first experience and RTL

Hebrew is a core product requirement, not an optional translation layer. All visible user-facing content must be in natural Hebrew: navigation, headings, AI questions, questionnaire labels, validation, loading states, empty states, errors, confirmation dialogs, summary fields, and exported content.

- Set the document language and direction to `<html lang="he" dir="rtl">`.
- Use logical CSS properties such as `margin-inline-start`, `padding-inline-end`, `border-inline-start`, and `text-align: start`; avoid hard-coded left/right layout rules unless intentionally necessary.
- Follow the installed version of shadcn/ui and its underlying primitives for RTL support. Verify menus, dialogs, selection controls, tooltips, and side panels individually; `dir="rtl"` alone is not enough.
- Use `dir="auto"` for user-entered or mixed-language content when appropriate. Isolate English technical terms, URLs, email addresses, code, and numeric values using suitable bidirectional markup (e.g., `<bdi>` or `dir="ltr"` for code blocks).
- Preserve logical DOM order for keyboard and screen reader navigation. Mirror only directional controls, not symbols such as checkmarks, logos, or document icons.
- Use Hebrew terminology consistently. Prefer `בינה מלאכותית`, `הגדרת הפרויקט`, `דרישות`, `מידע חסר`, and `שאלות הבהרה` rather than exposing internal labels such as `LLM`, `tool call`, `schema`, or `JSON`.
- Use concise, respectful, plural or gender-neutral phrasing when practical. Avoid overly formal Hebrew, literal machine translations, and unnecessary English jargon.
- The model should respond in natural Hebrew by default, including questions and document generation. Preserve meaningful original technical names when the user supplies them.
- Test long Hebrew strings, mixed Hebrew/English domains, punctuation, dates, currency, and Markdown rendering in both desktop and mobile layouts.

### Proposed microcopy

| Context | Hebrew text |
| --- | --- |
| New project | פרויקט חדש |
| Start | בואו נתחיל |
| Input | איזה פרויקט תרצו לתכנן? |
| Assistant | עוזר האפיון |
| Question label | שאלת הבהרה |
| Answer placeholder | כתבו כאן את התשובה שלכם… |
| Send | שליחה |
| Unknown answer | לא יודע/ת כרגע |
| Not applicable | לא רלוונטי |
| Edit | עריכה |
| Summary | המידע שנאסף |
| Missing | טרם הוגדר |
| Proposed | הצעה לבדיקה |
| Confirmed | אושר |
| Open issues | שאלות פתוחות |
| Generate draft | יצירת טיוטת מסמך |
| Review | בדיקה ואישור |
| Error | לא הצלחנו לקבל תשובה. אפשר לנסות שוב. |

## 10. Implementation in the selected repository

Foundation: [shadcn-ui/chatbot-template](https://github.com/shadcn-ui/chatbot-template).

The upstream template provides the starting UI and chat infrastructure. Reuse its working conversation and interactive-question components rather than rebuilding them unnecessarily. Do not preserve its default branding just because it is already implemented.

### Implementation strategy

1. Inspect the actual fork, its installed framework versions, theme tokens, root layout, and existing chat/question components before editing. Exact file paths and upstream implementation details can change.
2. Introduce the global palette and Hebrew font first. Map them to the existing shadcn theme variables instead of scattering hard-coded colors through components. If the installed version uses HSL channels, OKLCH, or Tailwind v4 theme mappings, use the format expected by that version.
3. Configure the root language and RTL behavior. Localize existing user-facing UI, including tool-generated questionnaire controls.
4. Replace the generic chat welcome screen with the project-domain entry screen. Preserve the existing backend and tool-calling flow until the domain-specific logic is implemented.
5. Adapt the conversation layout and add the structured project summary component. Make the question, answer, and state displays reusable.
6. Implement the review and export view with the same typography and color tokens. Test rendering of Hebrew Markdown.
7. Remove or hide out-of-scope template UI (model picker, unrelated demo tools, unnecessary navigation, theme switching) unless it is required for development. Keep developer configuration separate from the main experience.
8. Verify responsive behavior, keyboard navigation, state/error handling, and design consistency before adding extra features.

### Suggested CSS tokens

The following is a starting point, not a drop-in replacement for every version of the upstream theme. Map these tokens to the existing styling system.

```css
:root {
  --app-canvas: #f0e9de;
  --app-ink: #000000;
  --app-brand-red: #d90000;
  --app-surface: #f8f4ed;
  --app-surface-hover: #e8dfd2;
  --app-muted-ink: #5e584f;
  --app-divider: #bdb4a7;
  --app-control-border: #8b847a;
  --app-red-text: #b80000;
  --app-red-hover: #b80000;
  --app-on-accent: #ffffff;
  --app-subtle-red: #f8deda;
  --app-radius: 8px;
}

body {
  background: var(--app-canvas);
  color: var(--app-ink);
  font-family: var(--font-heebo), Heebo, Arial, sans-serif;
  text-align: start;
  line-height: 1.6;
}

:focus-visible {
  outline: 2px solid var(--app-red-text);
  outline-offset: 3px;
}
```

Use the font integration supported by the actual framework version (e.g., Next.js font loading or a licensed local font). Keep colors centralized. Do not override component accessibility or application functionality just to match a screenshot.

## 11. What to avoid

- A default ChatGPT clone or a generic white-and-blue SaaS dashboard.
- Purple gradients, AI sparkles everywhere, futuristic robot imagery, glass cards, or heavy shadows.
- Excessive rounded cards, colored chat bubbles, or decorative badges for ordinary labels.
- Fixed domain menus that prevent users from describing their own project.
- A presentation-style page that looks good at one viewport but is hard to use on a real device.
- Decorative progress percentages or readiness scores that imply accuracy without evidence.
- Long questionnaires on first entry; ask relevant follow-up questions progressively.
- Presenting AI suggestions as confirmed client requirements, or hiding unresolved questions.
- Mixing LTR and RTL layouts carelessly, leaving English template labels visible, or rendering Hebrew with unreadable letter spacing.
- Adding unrelated project management features, Gantt charts, dashboards, or enterprise workflows before the discovery MVP works.

## 12. Design acceptance criteria

The design is ready for the initial academic demonstration when:

- [ ] The landing screen, conversation, summary, and review screen visibly share the presentation's black/red/off-white visual identity.
- [ ] The sampled colors are implemented as centralized design tokens; small text and actionable controls have sufficient contrast.
- [ ] Hebrew typography is consistent and readable; all user-facing copy and AI responses are Hebrew-first.
- [ ] RTL layout works at desktop and mobile sizes, including mixed-language text and interactive questionnaire controls.
- [ ] The user can enter any project domain without a fixed-category restriction.
- [ ] The current question and next action are visually obvious; free-text and choice controls are accessible.
- [ ] The summary clearly distinguishes actual user-confirmed information from proposals, missing data, and unresolved questions.
- [ ] The final document is a readable, editable Hebrew draft and human approval is explicit.
- [ ] Loading, empty, error, focus, disabled, and retry states are styled and understandable.
- [ ] The layout remains readable at narrow widths (e.g., 320–390px), desktop widths, and browser zoom, without content being clipped.
- [ ] No unrelated upstream branding or default color palette remains visible in the main user flow.
- [ ] The original logo and any optional graphics are used only when suitable source assets are available and their rendering has been checked.

## 13. Guidance for AI coding assistants

Read both `PROJECT_BRIEF.md` and this document before implementation. The project brief governs product behavior, academic purpose, and AI logic. This design guide governs visual identity and interaction design.

Prioritize a small, coherent, Hebrew-first experience over a large feature set. Start by inspecting the actual repository and preserve working infrastructure. Implement reusable tokens and components, avoid one-off styling, and ensure that changes do not break the existing chat or tool-calling behavior. Treat the examples in this document as design proposals; do not hard-code sample construction or software questions instead of implementing adaptive domain behavior.

The final product should communicate the same idea as the presentation: **uncertainty on entry, a guided human–AI dialogue, and clear requirements that a human can review and own.**
