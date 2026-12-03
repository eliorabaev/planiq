# How PlanIQ works

PlanIQ helps someone turn a rough project idea into a structured requirements brief. The user describes the project in Hebrew, answers follow-up questions, reviews what has been collected, and edits or exports a Markdown document. The AI guides the interview and proposes structured updates. The application applies rules for confirmation, and the user decides when to approve the brief.

## 1. The project discovery flow

1. The user enters a free-text project description. The example chips fill the field with editable text.
2. The assistant uses the description and conversation history to identify the project domain and ask a relevant question. It can ask through ordinary chat or offer a short questionnaire.
3. The project summary updates as the assistant records details. It distinguishes confirmed information, proposals, open questions, and items marked not applicable.
4. **יצירת טיוטה** builds a Hebrew brief from the project description and the information collected so far. The user can start before answering every question.
5. The review screen provides a formatted preview, a Markdown editor, explicit approval, and copy and download actions.

The question count varies by conversation. The system prompt tells the model to prioritize the most useful gap at each turn. For a community event that might be the venue or expected attendance. For an appointment app it might be who can book or how availability is managed. The user can stop and review a draft whenever the current response finishes.

## 2. Models and provider selection

The browser calls PlanIQ's Next.js route at `/api/chat`. The route uses the Vercel AI SDK to handle the conversation, tool calls, and streaming.

| Model ID                    | Provider path                          | When it is used                                                                         |
| --------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| `gemini-3.5-flash-lite`     | Google Gemini API via `@ai-sdk/google` | Default when the server has `GEMINI_API_KEY`.                                           |
| `anthropic/claude-sonnet-5` | Vercel AI Gateway                      | First configured model when the Gemini key is absent. Gateway credentials are required. |
| `openai/gpt-5.6-terra`      | Vercel AI Gateway                      | An allowlisted Gateway model that a caller can select through the API.                  |

The page passes model names and IDs to the browser, and the conversation uses the first model in that list. The server independently checks the requested ID against its allowlist. Gemini requests use the key from the server environment. The public page receives model information only. The model list and routing behavior are defined in [lib/models.ts](lib/models.ts), [app/page.tsx](app/page.tsx), and [the chat route](app/api/chat/route.ts).

## 3. What the browser sends

The `useChat` hook stores the conversation as an array of AI SDK `UIMessage` objects. Each message has an ID, a role, and an array of typed parts. A text part has a `text` value. Tool parts can carry inputs, results, and a status. Each request includes the conversation history so the server can rebuild the current project state and give the model its previous context. [Chat component](components/chat.tsx), [Message and tool types](tools/index.ts)

Example request for a first message, with illustrative IDs:

```http
POST /api/chat
Content-Type: application/json
```

```json
{
  "id": "chat-1",
  "trigger": "submit-message",
  "model": "gemini-3.5-flash-lite",
  "messages": [
    {
      "id": "user-1",
      "role": "user",
      "parts": [
        { "type": "text", "text": "אני רוצה להפיק אירוע לקהילה המקומית." }
      ]
    }
  ]
}
```

The transport can also include `messageId` when an action targets an existing message. The route reads `model` and validates `messages`. The provider key and system instructions are supplied on the server.

## 4. What the server sends to the model

1. The route validates message and tool shapes with `validateUIMessages` and rejects client-supplied system messages.
2. It replays the transcript to reconstruct project fields and recomputes prior project-state tool results using the transcript evidence.
3. `convertToModelMessages` turns UI parts into the SDK's model messages. The SDK adapter then serializes those messages for Google Gemini or the AI Gateway.
4. `streamText` supplies the history, the Hebrew discovery prompt, and the two discovery tools. The prompt tells the model to adapt to the domain, prefer one focused question, reuse earlier answers, and surface uncertainty or contradictions.
5. Text and tool events stream back to `useChat`. For example, a `text-delta` event adds text to the current response, and a `tool-input-available` event carries the completed input for a tool call. The UI renders the response as it arrives and displays a waiting indicator during submission and streaming.

For the direct Gemini path, the Google adapter maps the SDK request to Gemini's `systemInstruction`, conversation `contents`, and tool declarations. PlanIQ keeps one application-level message format across its provider paths.

The route sets an output token limit of 8,192, a stop condition of five model steps per request, and a 30-second deployment duration setting. A model step is part of one response and can include a tool call. The conversation can continue over multiple requests. [Route handler](app/api/chat/route.ts), [Discovery prompt](lib/discovery-prompt.ts)

## 5. How tool calls drive the interview

### `ask_user` collects an answer from a person

When the model has meaningful choices, it can send one or more questions with exactly three options each. The browser shows a questionnaire with those options and a write-in field. While it is awaiting an answer, the tool part has the state `input-available`. The UI adds the user's response to that same tool call and changes its state to `output-available`. A completed questionnaire triggers the next request automatically. [Question tool](tools/ask_user.ts), [Question card](components/question-card.tsx)

Example of a questionnaire part after the user answers:

```json
{
  "type": "tool-ask_user",
  "toolCallId": "question-1",
  "state": "output-available",
  "input": {
    "questions": [
      {
        "question": "איפה יתקיים האירוע?",
        "choices": ["בחצר פרטית", "במרכז קהילתי", "בפארק ציבורי"]
      }
    ]
  },
  "output": [{ "question": "איפה יתקיים האירוע?", "answer": "בחצר פרטית" }]
}
```

### `update_project_state` records information on the server

When the model learns something useful, it can send a small batch of field updates. Each field has a stable key, a label, a value, and an input status of `proposed` or `open`. Stable keys such as `venue` let the application update a field when a user corrects it. Zod validates the tool inputs. [State-update tool](tools/update_project_state.ts), [Project state](lib/project-state.ts)

For the questionnaire answer above, the model could call the tool with:

```json
{
  "fields": [
    {
      "key": "venue",
      "label": "מיקום האירוע",
      "value": "בחצר פרטית",
      "status": "proposed"
    }
  ]
}
```

The server can return the field as `confirmed` because the value matches a submitted answer exactly. The `sourceMessageId` points to the message that carries the evidence. The questionnaire answer sits inside an assistant message as a tool result, so the source ID refers to that message.

```json
{
  "fields": [
    {
      "key": "venue",
      "label": "מיקום האירוע",
      "value": "בחצר פרטית",
      "status": "confirmed",
      "sourceMessageId": "assistant-1"
    }
  ]
}
```

| Status           | How to read it                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `confirmed`      | The proposed value exactly matches the full, trimmed user message or an eligible questionnaire answer available at that point in the conversation. |
| `proposed`       | The model inferred or paraphrased a detail that still needs review.                                                                                |
| `open`           | A detail needs clarification, or the user gave a recognized unknown answer such as `לא ידוע כרגע`.                                                 |
| `not_applicable` | The evidence matches a recognized response such as `לא רלוונטי`.                                                                                   |

The exact-match rule is deliberately conservative. A paraphrase can be accurate and still appear as a proposal. Replacing a confirmed or not-applicable field requires matching user evidence. The server can continue generation with the state-update result in the same request.

## 6. How the summary and brief are built

The live summary reads the project fields by replaying the conversation with `readProjectState`. Its open-item count comes from fields actually marked `open`. On desktop the summary appears beside the conversation. On mobile it opens from **הצגת סיכום הפרויקט**. [Summary component](components/project-summary.tsx)

The **יצירת טיוטה** button assembles the document directly in the browser from the original description, the validated fields, and any currently unanswered questionnaire questions. The generated Markdown separates confirmed details, proposals, open questions, and items marked not applicable. [Brief builder](lib/project-brief.ts)

The user can copy or download a draft with open questions. **אישור המסמך** records explicit approval for the current text. Editing the document returns it to draft. If new conversation details change the generated source, the review screen keeps the user's edits until they choose to replace the draft with the updated version. Copy and download include the draft or approved status. [Review component](components/project-review.tsx)

## 7. Running locally and session behavior

- Install dependencies with `pnpm install`. Put `GEMINI_API_KEY` in `.env.local`, then start Next.js with `npm run dev`. Open the URL printed by the dev server.
- The browser holds the conversation, summary, and editable brief in memory for the current page. Download the Markdown file to keep a copy after refreshing or starting a new project.
- `/api/chat` is currently unauthenticated. Requests on a public deployment can consume credits from its configured provider.

For the product requirements and planned improvements, see the [project brief](PROJECT_BRIEF.md), [design guidelines](DESIGN_GUIDELINES.md), and [implementation plan](DESIGN_IMPLEMENTATION_PLAN.md).
