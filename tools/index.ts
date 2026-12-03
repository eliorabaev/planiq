import { type InferUITools, type UIDataTypes, type UIMessage } from "ai"

import type { ProjectSession } from "@/lib/project-state"
import { askUser } from "./ask_user"
import { githubRepo } from "./github_repo"
import { createUpdateProjectStateTool } from "./update_project_state"
import { getWebSearch } from "./web_search"

export function getDiscoveryTools(session?: ProjectSession) {
  return {
    ask_user: askUser,
    update_project_state: createUpdateProjectStateTool(session),
  }
}

export function getTools(modelId: string) {
  const tools = {
    ...getDiscoveryTools(),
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
  InferUITools<
    ReturnType<typeof getDiscoveryTools> & { github_repo: typeof githubRepo }
  > & {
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
