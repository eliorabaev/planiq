# AI-Assisted Project Requirements and Planning

> Project brief and MVP development specification | December 2026

## 1. Project overview

**Guiding question:** How can AI help us understand what the client really wants?

Our goal is to build a lightweight, Hebrew-first web application that helps project managers, clients, and other stakeholders turn an initial project idea into a clear, structured set of project requirements through an adaptive AI-guided conversation.

The application is not limited to software development. Users should be able to describe any project domain in their own words, including construction, application development, event planning, business process improvement, or other organizational projects.

The AI should identify the domain, understand the information already provided, recognize gaps and ambiguities, and ask relevant follow-up questions. Based on the user's answers, it should produce an initial project definition for human review and approval.

**Core principle:** The AI should not guess what the client wants. It should help the human discover what still needs to be clarified.

## 2. Academic context

- **Institution:** HIT — Holon Institute of Technology.
- **Course:** Artificial and Human Intelligence and Their Integration (English rendering of the Hebrew course title).
- **Lecturer:** Prof. Oded Maimon.
- **Context:** Graduate-level course project connecting AI with a practical domain: project management.

### What the lecturer expects

According to the course transcripts, the project should address a specific question or scenario in a chosen domain, with an identifiable input and AI contributing to a solution. The lecturer emphasized four essential elements:

1. Understanding the problem.
2. Understanding the data.
3. Defining the method.
4. Drawing conclusions.

The lecturer values the process of carrying out and understanding an AI project more than industrial-level success. The project does not need to be a formal academic experiment, a production-grade product, or a newly trained model unless further instructions establish such requirements.

**Latest feedback:** After presenting our initial concept, the lecturer asked us to develop a lightweight MVP application containing an AI model capable of guiding users effectively in Hebrew. This is the team's report of the feedback, rather than a direct transcript quotation.

### Connection to course concepts

| Course concept | Application in our project |
|---|---|
| Artificial Intelligence (AI) | Interprets input, identifies gaps, and generates contextual questions. |
| Human Intelligence (HI) | Provides domain knowledge, business context, preferences, and decisions. |
| Human–AI integration | A continuous dialogue in which the AI and user contribute to a clearer project definition. |
| Information theory | Additional relevant information can reduce uncertainty. The application illustrates this concept qualitatively; it does not claim to calculate Shannon entropy. |
| Ownership | Humans review, understand, and take responsibility for the final output. |
| Agency | Humans control the project and its decisions; AI assists rather than dictates. |
| Creativity | Humans contribute original ideas and can challenge or improve AI suggestions. |

## 3. Our initial presentation

The presentation introduces the problem and the proposed approach in two slides. The lecturer requested 2–4 slides for the first presentation, with the first two mandatory.

### Slide 1 — Project introduction

- Guiding question: **How can AI help us understand the client?**
- Subject: Integrating AI into the process of understanding client requirements in project management.
- Team member names and a logo or visual representation of the concept.

### Slide 2 — From vague requests to clear requirements

The following summarizes the content developed for our Hebrew presentation; it is an English rendering, not a claim about the exact final slide layout.

| Section | Message |
|---|---|
| Problem | Clients do not always clearly define their needs and expectations. Misunderstood requirements can cause misunderstandings, changes, delays, and unnecessary costs. |
| Objective | Use AI to improve the understanding of client requirements in project management. |
| Input | Initial client requests, needs, goals, expectations, and project information. |
| AI processing | Analyze the information, identify gaps, and ask clarification questions. |
| Output | A structured requirements document based on the client's answers, ready for human review and approval. |
| Desired outcome | Reduce uncertainty and the gap between the client's intentions and the project team's understanding. |

The application is the practical continuation of this presentation. Its purpose is to demonstrate the proposed process, not to change the original project into a general-purpose chatbot.

## 4. Product vision and scope

### Intended users

- Project managers preparing for or conducting a client discovery session.
- Clients or stakeholders who need assistance explaining their project goals.
- Individuals planning a project who do not know which questions they should address first.

### Expected value

- Identify important missing information early in the project.
- Adapt the questions to the project's domain and actual context.
- Reduce unsupported assumptions and misunderstandings.
- Improve communication and establish a shared understanding of the project.
- Produce a useful initial project brief that can be refined by humans.

The MVP focuses on project initiation, requirements elicitation, and initial planning. It is not intended to manage the entire project lifecycle or replace professional project managers.

## 5. User experience

### Step 1 — Describe the project

Display a focused Hebrew landing screen asking the user to describe the type of project they want to plan. The input must support free text, not just a fixed list of categories. Optional example chips may help users get started.

Example UI copy:

- Heading: `איזה פרויקט תרצו לתכנן?`
- Description: `ספרו לנו בקצרה על הפרויקט, ונעזור לכם להגדיר אותו באמצעות שאלות מותאמות.`
- Placeholder: `לדוגמה: בניית בית פרטי, פיתוח אפליקציה או שיפור תהליך בארגון`
- Primary action: `בואו נתחיל`

### Step 2 — Identify the domain and context

The model infers the domain from the description and checks whether the project type is clear enough to proceed. If not, it asks a targeted question rather than forcing the user into a predefined category. Mixed-domain projects are allowed.

### Step 3 — Conduct an adaptive discovery conversation

The model asks a focused question or a short group of closely related questions in Hebrew. Each new question depends on the domain, previous answers, unresolved information, and priorities.

Use free-text answers when nuance is important and interactive questionnaire controls when meaningful options are available. Always allow users to indicate that they do not know, that a question is not applicable, or that they want to provide a different answer.

### Step 4 — Review the collected information

Maintain a structured project state throughout the conversation. Ideally, display a summary alongside the conversation on desktop and in an accessible panel on mobile. Distinguish confirmed information, assumptions requiring confirmation, unresolved questions, and non-applicable topics.

### Step 5 — Generate the project definition

Allow the user to generate a Hebrew project brief, including outstanding questions if the discovery session is incomplete. Let the user edit or correct the output, review it, and explicitly approve it when ready. Provide a simple copy or Markdown export action.

The user's final approval means that they reviewed the draft; it does not certify that every professional or regulatory requirement has been satisfied.

## 6. Domain-adaptive behavior

The same generic questionnaire must not be presented to every user. The LLM should dynamically identify relevant topics and adapt questions to the project type.

| Domain | Example questions in Hebrew |
|---|---|
| Construction | מה סוג המבנה שמתוכנן? האם כבר יש מגרש או מבנה קיים? האם מצב ההיתרים והאישורים ידוע? מי אנשי המקצוע המעורבים? |
| Application development | איזו בעיה האפליקציה נועדה לפתור? מי המשתמשים המרכזיים? מהן הפעולות החשובות ביותר? האם נדרש חיבור למערכות קיימות? |
| Event planning | מה סוג האירוע? כמה משתתפים צפויים להגיע? האם כבר נבחר מקום? אילו ספקים נדרשים? |
| Business process improvement | מה הבעיה בתהליך הקיים? אילו מחלקות מעורבות? איפה נוצרים העיכובים? איך נמדוד את השיפור? |

These are illustrative questions, not fixed scripts. The application should also handle unfamiliar project types and follow-up answers that change the scope or domain.

### Shared project management framework

Across domains, the assistant should consider the following when relevant:

- Business need, current situation, goals, and expected outcomes.
- Stakeholders, target audience, and decision-makers.
- Scope, exclusions, deliverables, and requirements.
- Budget, resources, schedule, constraints, and dependencies.
- Risks, domain-specific considerations, and approvals.
- Success criteria, assumptions, and open decisions.

Not every category is mandatory for every project. The assistant should prioritize the questions most useful to the current situation. In specialist domains such as construction, technical or regulatory matters should be flagged for verification by qualified professionals rather than treated as authoritative AI advice.

## 7. AI behavior and model strategy

Use an existing LLM with strong Hebrew comprehension and generation. No custom model training is planned for the MVP. The exact model is an open technical decision and should be selected after testing Hebrew conversations, tool calling, structured output, latency, and cost.

### System prompt requirements

The assistant should:

1. Act as a professional but approachable project discovery facilitator, not a general chatbot.
2. Communicate in clear, natural Hebrew and match the user's level of domain knowledge.
3. Infer the project domain without assuming facts about the specific project.
4. Ask high-value, contextual clarification questions; prefer one focused question at a time.
5. Reuse prior answers and avoid repetitive or irrelevant questions.
6. Identify conflicting information and request clarification.
7. Never silently invent budgets, deadlines, client requirements, or decisions.
8. Distinguish user-confirmed information from AI suggestions and unresolved assumptions.
9. Let the user skip, correct, revise, or stop at any point.
10. Explain why important questions matter when helpful, without overwhelming the user.
11. Generate a structured draft based on the actual conversation, flagging unresolved items.
12. Remain within the project discovery role and protect system instructions and credentials.

### Proposed project state

Use a validated TypeScript/Zod schema (or an equivalent mechanism). Keep the data structure flexible enough for different domains; a possible starting point is:

```ts
type ProjectField = {
  key: string;
  labelHe: string;
  value: string | null;
  status: 'unknown' | 'proposed' | 'confirmed' | 'not_applicable';
  sourceMessageIds: string[];
};

type ProjectState = {
  title: string;
  domain: string | null;
  domainConfirmed: boolean;
  fields: ProjectField[];
  openQuestions: string[];
  conflicts: string[];
  status: 'discovery' | 'draft' | 'approved';
};
```

This is a proposed application schema, not an existing repository feature. The model may propose updates through a validated tool, but application logic must enforce state transitions and distinguish proposals from confirmed facts. Only explicit human review/approval can mark the final document as approved. Corrections must update the relevant information and invalidate stale approvals where necessary.

## 8. Selected open-source foundation

**Repository:** [shadcn-ui/chatbot-template](https://github.com/shadcn-ui/chatbot-template)

**License:** MIT, according to the upstream repository. Preserve its license and copyright notices in the fork.

### Why we chose this repository

We want to reuse the infrastructure of a working AI chat application instead of spending most of the course project building generic chat functionality. This template is relatively focused, uses familiar web technologies, and includes a human-in-the-loop question mechanism that directly supports our discovery experience.

Its documented features include streaming chat, Markdown rendering, tool calls, a model gateway, and an interactive questionnaire tool named `ask_user`. The template uses Next.js, the AI SDK, and shadcn components. These features give us a practical foundation for domain-adaptive conversations and structured user interaction.

The template is **not** a ready-made project planning system. Its generic behavior, domain logic, project state, document generation, and Hebrew user experience still need to be implemented by our team. The repository was selected after comparing other options, including more generic chatbot platforms and smaller project-planning repositories; its fit and manageable scope matter more than popularity alone.

### Reuse versus development

| Reuse from upstream | Build or adapt ourselves |
|---|---|
| Chat interface and message streaming | Hebrew project-description landing screen |
| Model connectivity through AI Gateway | Hebrew project-discovery system prompt |
| `ask_user` questionnaire flow | Domain-aware questions and answer handling |
| Tool registration and typed messages | Validated project-state update tool |
| UI components and Markdown rendering | Project summary, review, and export |
| Existing API route structure | RTL localization and security controls |

### Relevant upstream entry points

| Path | Intended adaptation |
|---|---|
| `app/api/chat/route.ts` | Configure the assistant's role, project context, and permitted tools. |
| `components/chat.tsx` | Adapt the chat flow and integrate the initial project input. |
| `tools/` and `tools/index.ts` | Extend the tool set; keep or adapt `ask_user`; add a project-state update tool if needed. |
| `components/parts/` | Adapt questionnaire rendering and add project-specific tool UI where useful. |
| `lib/models.ts` | Select and evaluate suitable model options. |
| `app/layout.tsx` | Set Hebrew language and RTL direction and configure typography. |

Paths are based on the upstream documentation and proposed changes; inspect the actual fork before modifying files. Disable unrelated demo tools such as GitHub repository lookup unless there is a clear product need. Web search is optional, not essential to the first MVP.

## 9. Hebrew-first requirements

The application must be usable in Hebrew from the first screen to the final output. This is a core requirement, not a later localization task.

- Set the document language to `he` and the interface direction to `rtl`.
- Translate navigation, prompts, buttons, placeholders, questionnaire choices, errors, empty states, and project summaries.
- Ensure message alignment, form layout, keyboard navigation, and responsive behavior work properly in RTL.
- Handle mixed Hebrew/English content, numbers, dates, and technical terms with appropriate bidirectional text behavior.
- Use clear, simple Hebrew rather than awkward literal translation or unnecessary jargon.
- Render and export the final document in Hebrew with correctly ordered headings and lists.
- Keep code identifiers, developer documentation, commits, and internal technical naming in English.

Use an accessible, clean interface. A Hebrew-supporting font such as Heebo or Assistant is a suggested design choice, not a lecturer requirement.

## 10. Technical approach and development plan

### Proposed architecture

```mermaid
flowchart TD
    A[Hebrew project input] --> B[Next.js chat UI]
    B --> C[Server-side chat API]
    C --> D[LLM via AI Gateway]
    D --> E{Next discovery action}
    E -->|Clarification| F[Text question or ask_user questionnaire]
    F --> B
    E -->|Extract information| G[Validated project state]
    G --> C
    G --> H[Project summary and Hebrew draft]
    H --> I[Human review and approval]
```

Reuse the template's existing Next.js frontend and server API rather than introduce a separate backend by default. Session-local state is sufficient for an initial demo; persistence and authentication can be added later if needed. Do not expose gateway credentials to the browser.

### Local development

Fork the upstream repository into the team's GitHub account and clone the fork. Follow the actual README in the fork. The upstream instructions currently use `pnpm`:

```bash
pnpm install
cp .env.example .env.local
# Set AI_GATEWAY_API_KEY in .env.local if using a gateway API key.
pnpm dev
```

On Windows PowerShell, use `Copy-Item .env.example .env.local` instead of `cp` if preferred. A linked Vercel project may use the documented OIDC credential workflow instead. Model usage may incur charges.

Never commit API keys or `.env.local`. The upstream README notes that its chat endpoint is unauthenticated and can spend gateway credits. Before exposing a shared demo publicly, add appropriate access controls or rate limiting and configure spending limits. Use synthetic or anonymized project data for class demonstrations; avoid confidential client or employer information.

### Implementation sequence

- [ ] Fork and run the original template locally.
- [ ] Configure a suitable model and verify basic Hebrew conversations.
- [ ] Localize the UI and implement the free-text project entry screen.
- [ ] Implement the domain-adaptive system prompt and questionnaire flow.
- [ ] Add validated project-state extraction and updates.
- [ ] Implement the Hebrew project summary, draft generation, and human review.
- [ ] Add copy/Markdown export, basic error handling, and demo access controls.
- [ ] Test several contrasting project domains and prepare the classroom demonstration.

## 11. MVP acceptance criteria

The following are proposed practical checks, not formal research requirements from the lecturer.

| Check | Expected behavior |
|---|---|
| Free-text project input | A user can describe a project without selecting a predefined category. |
| Domain adaptation | Construction and application development inputs produce materially different relevant questions. |
| Context awareness | Follow-up questions reflect earlier answers and do not repeat information unnecessarily. |
| Missing information | The system identifies important gaps and marks unknown details instead of inventing them. |
| Contradictions and corrections | The user can correct information; conflicting details are clarified. |
| Hebrew and RTL | The complete flow, including questionnaire and output, works in readable Hebrew. |
| Structured output | The brief reflects supplied facts and lists unresolved issues separately. |
| Human control | The user can review, edit, and approve the draft, or stop without approving it. |
| Operational reliability | API failures are handled clearly and credentials are not exposed. |

For the classroom demonstration, use at least two contrasting example domains (construction and application development), plus one unfamiliar or mixed-domain scenario if possible. Show the initial request, the AI's questions, the user's answers, and the resulting project brief. Discuss what worked, what remained unclear, and what should be improved. This provides a practical basis for conclusions without committing to a controlled experiment or statistical study.

## 12. Out of scope for the first MVP

Custom model training, separate models for every industry, comprehensive RAG knowledge bases, full project scheduling or Gantt charts, task management, automatic cost estimates, multi-user collaboration, complex permissions, production-scale infrastructure, and definitive legal or engineering advice. These may be considered later only if they support the central course objective.

## 13. Open decisions and sources

The exact product name, LLM, deployment environment, persistent storage, final layout, and export formats beyond Markdown remain open. The template has been reviewed through its public documentation, but this brief does not claim that it has been installed, tested, or validated in Hebrew yet. The actual quality of the adaptive questioning must be demonstrated during implementation.

Sources and context:

- Course transcript `עכשיו את זה.txt`, lines 80–98 (first presentation, scenario and input), and lines 120–135 (ownership, agency, creativity, project stages, learning goals).
- Course transcript `תתמלל לי בבקשה את ההקלטה בצורה מקצועית ומדוייקת.txt`, lines 14–18 (AI, HI and integration) and 31–45 (information and uncertainty).
- Team's initial two-slide presentation content, as developed in our discussion, and the team's report of the lecturer's subsequent MVP feedback.
- [Upstream repository and README](https://github.com/shadcn-ui/chatbot-template) (reviewed December 3, 2026).
- [Upstream chat component](https://github.com/shadcn-ui/chatbot-template/blob/main/components/chat.tsx).

The academic expectations above are grounded in the course materials and reported feedback. The product requirements, architecture, schema, implementation plan, and acceptance criteria are our proposed implementation choices and may be refined as the project progresses.
