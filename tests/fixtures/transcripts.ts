import type { ChatUIMessage } from "@/tools"

export const renovationDescription = "אנחנו מתכננים לשפץ מטבח בדירה קיימת."
const workQuestion = "האם תגורו בדירה בזמן השיפוץ?"
const workAnswer = "נישאר בדירה בזמן השיפוץ"

export const renovationTranscript = [
  {
    id: "renovation-intake",
    role: "user",
    parts: [{ type: "text", text: renovationDescription }],
  },
  {
    id: "renovation-questionnaire",
    role: "assistant",
    parts: [
      {
        type: "tool-ask_user",
        toolCallId: "renovation-occupancy-question",
        state: "output-available",
        input: {
          questions: [
            {
              question: workQuestion,
              choices: [workAnswer, "נעבור זמנית", "לא ידוע כרגע"],
            },
          ],
        },
        output: [{ question: workQuestion, answer: workAnswer }],
      },
    ],
  },
  {
    id: "renovation-continuation",
    role: "assistant",
    parts: [
      {
        type: "tool-update_project_state",
        toolCallId: "renovation-occupancy-update",
        state: "output-available",
        input: {
          fields: [
            {
              key: "occupancy",
              label: "מגורים בזמן העבודות",
              value: workAnswer,
              status: "proposed",
            },
          ],
        },
        output: { fields: [] },
      },
    ],
  },
] satisfies ChatUIMessage[]

export const unsupportedOverwrite = {
  id: "renovation-overwrite",
  role: "assistant",
  parts: [
    {
      type: "tool-update_project_state",
      toolCallId: "renovation-unsupported-update",
      state: "output-available",
      input: {
        fields: [
          {
            key: "occupancy",
            label: "מגורים בזמן העבודות",
            value: "הדירה תהיה פנויה",
            status: "proposed",
          },
        ],
      },
      output: {
        fields: [
          {
            key: "occupancy",
            label: "מגורים בזמן העבודות",
            value: "הדירה תהיה פנויה",
            status: "confirmed",
            sourceMessageId: "renovation-questionnaire",
          },
        ],
      },
    },
  ],
} satisfies ChatUIMessage

export const appDescription = "אנחנו רוצים אפליקציה לקביעת תורים במרפאה."
const reminderQuestion = "איך המטופלים יקבלו תזכורת לתור?"

export const appTranscript = [
  {
    id: "app-intake",
    role: "user",
    parts: [{ type: "text", text: appDescription }],
  },
  {
    id: "app-budget-question",
    role: "assistant",
    parts: [{ type: "text", text: "מה התקציב לגרסה הראשונה?" }],
  },
  {
    id: "app-budget-answer",
    role: "user",
    parts: [{ type: "text", text: "לא ידוע כרגע" }],
  },
  {
    id: "app-continuation",
    role: "assistant",
    parts: [
      {
        type: "tool-update_project_state",
        toolCallId: "app-budget-update",
        state: "output-available",
        input: {
          fields: [
            {
              key: "budget",
              label: "תקציב לגרסה הראשונה",
              value: "לא ידוע כרגע",
              status: "proposed",
            },
          ],
        },
        output: { fields: [] },
      },
      {
        type: "tool-ask_user",
        toolCallId: "app-reminder-question",
        state: "input-available",
        input: {
          questions: [
            {
              question: reminderQuestion,
              choices: ["מסרון", "דוא״ל", "ללא תזכורת"],
            },
          ],
        },
      },
    ],
  },
] satisfies ChatUIMessage[]
