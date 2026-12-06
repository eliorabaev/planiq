import { tool } from "ai"

import {
  applyChatProposalWithDiagnostics,
  chatProposalResultSchema,
  chatProposalSchema,
  replayProjectSession,
  type ChatProposalDiagnostics,
  type ProjectSession,
} from "@/lib/project-state"

/**
 * Builds the state-update tool bound to a request session and optional
 * diagnostic observer so live rejections can be logged and surfaced to
 * subsequent model steps without altering the canonical tool output schema.
 */
export function createUpdateProjectStateTool(
  session: ProjectSession = replayProjectSession([]),
  onProposal?: (diagnostics: ChatProposalDiagnostics) => void
) {
  return tool({
    description:
      "Propose project details and open issues in Hebrew. Use the current baseRevision. All evidence, item, and issue IDs are append-only and must be globally unique across turns (items and issues share one ID namespace; never reuse an existing ID — add a fresh suffix such as -r<baseRevision> or -2). For a conflict, cite the two conflicting claims as items and include both item IDs in the issue's dependsOnItemIds. Cite exact quotes from numbered sources using sourceIndex. For repeated quotes supply their UTF-16 start offset. Submit one batch per step.",
    inputSchema: chatProposalSchema,
    outputSchema: chatProposalResultSchema,
    execute: (update, { toolCallId }) => {
      const diagnostics = applyChatProposalWithDiagnostics(
        session,
        update,
        toolCallId
      )
      onProposal?.(diagnostics)
      return diagnostics.result
    },
  })
}
