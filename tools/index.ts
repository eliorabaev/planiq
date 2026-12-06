import { type InferUITools, type UIDataTypes, type UIMessage } from "ai"
import { z } from "zod"

import {
  chatProposalResultSchema,
  chatProposalSchema,
  projectUpdateResultSchema,
  projectUpdateSchema,
  type ChatProposalDiagnostics,
  type ProjectSession,
} from "@/lib/project-state"
import { askFocusedQuestion, askUser } from "./ask_user"
import { githubRepo } from "./github_repo"
import { createUpdateProjectStateTool } from "./update_project_state"
import { getWebSearch } from "./web_search"

/**
 * Exposes the discovery toolset bound to the current project session and
 * optional proposal observer for structured state-update diagnostics.
 */
export function getDiscoveryTools(
  session?: ProjectSession,
  onProposal?: (diagnostics: ChatProposalDiagnostics) => void
) {
  return {
    ask_user: askFocusedQuestion,
    update_project_state: createUpdateProjectStateTool(session, onProposal),
  }
}

export function getTools(modelId: string) {
  const tools = {
    ...getDiscoveryTools(),
    ask_user: askUser,
    update_project_state: {
      inputSchema: z.union([chatProposalSchema, projectUpdateSchema]),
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
        z.infer<typeof chatProposalSchema> | z.infer<typeof projectUpdateSchema>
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
