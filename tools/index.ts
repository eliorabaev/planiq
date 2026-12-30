import { type InferUITools, type UIDataTypes, type UIMessage } from "ai"
import { z } from "zod"

import {
  chatProposalResultSchema,
  chatProposalSchema,
  discoveryTurnSchema,
  projectUpdateResultSchema,
  projectUpdateSchema,
  transcriptExtractionSchema,
} from "@/lib/project-state"
import { askUser } from "./ask_user"
import { githubRepo } from "./github_repo"
import { getWebSearch } from "./web_search"

export function getTools(modelId: string) {
  const tools = {
    ask_user: askUser,
    update_project_state: {
      inputSchema: z.union([
        transcriptExtractionSchema,
        discoveryTurnSchema,
        chatProposalSchema,
        projectUpdateSchema,
      ]),
      outputSchema: z.union([
        chatProposalResultSchema,
        projectUpdateResultSchema,
      ]),
    },
    github_repo: githubRepo,
  }
  const webSearch = getWebSearch(modelId)
  return webSearch ? { ...tools, web_search: webSearch } : tools
}

export type ChatUIMessage = UIMessage<
  {
    // Milliseconds per reasoning part, keyed by its index in the message.
    reasoningDurations?: Record<number, number>
  },
  UIDataTypes,
  InferUITools<{
    ask_user: typeof askUser
    github_repo: typeof githubRepo
  }> & {
    update_project_state: {
      input:
        | z.infer<typeof transcriptExtractionSchema>
        | z.infer<typeof discoveryTurnSchema>
        | z.infer<typeof chatProposalSchema>
        | z.infer<typeof projectUpdateSchema>
      output:
        | z.infer<typeof chatProposalResultSchema>
        | z.infer<typeof projectUpdateResultSchema>
    }
    web_search: {
      input: { query?: string }
      output: unknown
    }
  }
>

export type ChatMessagePart = ChatUIMessage["parts"][number]

export type TextMessagePart = Extract<ChatMessagePart, { type: "text" }>

export type ReasoningMessagePart = Extract<
  ChatMessagePart,
  { type: "reasoning" }
>

export type SourceUrlPart = Extract<ChatMessagePart, { type: "source-url" }>

export type GithubRepoToolPart = Extract<
  ChatMessagePart,
  { type: "tool-github_repo" }
>

export type AskUserToolPart = Extract<
  ChatMessagePart,
  { type: "tool-ask_user" }
>

export type WebSearchToolPart = Extract<
  ChatMessagePart,
  { type: "tool-web_search" }
>
