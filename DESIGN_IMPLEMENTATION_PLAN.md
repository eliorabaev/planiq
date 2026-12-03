# PlanIQ design implementation

Use [DESIGN_GUIDELINES.md](DESIGN_GUIDELINES.md) for the visual design and [PROJECT_BRIEF.md](PROJECT_BRIEF.md) for the discovery flow. Build the branded Hebrew experience on the existing Next.js, shadcn, Gemini, and `ask_user` code. Keep each phase small enough to review on its own.

## Subagent workflow

- Give each coding subagent a phase and explicit file ownership. The lead agent owns `components/chat.tsx` and integrates the work there.
- Run phase 1 first. Phases 2 and 3 can run in parallel on separate components. Phase 4 can run alongside phase 3. Complete phases 5 and 6 against the session state from phase 4.
- Read the relevant installed Next.js docs before touching framework code. Keep the existing dependencies and routes wherever possible. Reuse components and keep project data in the current session.

## Phases

1. **Brand and RTL.** Own `app/layout.tsx`, `app/globals.css`, `components/site-header.tsx`, and the theme provider if needed. Set Hebrew and RTL, apply Heebo, and map the warm off-white, black, and red palette to existing theme tokens. Use the supplied `public/images/logo.png` in the header. Check the visible logo at mobile and desktop sizes and adjust its framing only if the transparent padding makes it appear too small. Keep the MVP in light mode.
2. **Project entry.** Own the landing component and example chips. Add the Hebrew headline, a labeled project description field, and `בואו נתחיל`. Reject blank input and have example chips fill the editable field. The lead connects submission to the existing chat flow. Use one optional illustration if it fits the layout.
3. **Discovery UI.** Own the composer, message presentation, and questionnaire UI. Make the current question prominent, label user answers, and localize controls, loading, and retry states. Keep streaming and questionnaire continuation working. Preserve typed or submitted text on failure so the user can retry.
4. **Discovery prompt and state.** Own the chat API and the session state schema. Give Gemini a Hebrew project-discovery prompt. Validate state updates and distinguish confirmed details, proposals, open questions, and items that are not applicable. Reuse `ask_user` for meaningful choices and support free-text answers.
5. **Project summary.** Own the summary component. Render the actual session state beside the conversation on desktop and behind a labeled control on mobile. Show only relevant project fields and keep open questions visible.
6. **Review and export.** Own the draft review component. Let users edit the Hebrew brief, review unresolved questions, explicitly approve it, and copy or download Markdown. Return an approved draft to review after a material edit.

## Verification

- Run `npm run lint` and `npm run typecheck` after integrating each phase.
- At 320 px, 390 px, and desktop widths, check logo legibility, readable Hebrew and mixed-direction text, contrast, keyboard focus, and horizontal overflow.
- Before calling the full flow complete, verify a construction project and an app project from initial input to draft export. Check that the questions differ, retry preserves the answer, and edits reopen review after approval.
