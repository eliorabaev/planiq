import { tool } from "ai"

import {
  applyChatProposal,
  chatProposalResultSchema,
  chatProposalSchema,
  replayProjectSession,
  type ProjectSession,
} from "@/lib/project-state"

export function createUpdateProjectStateTool(
  session: ProjectSession = replayProjectSession([])
) {
  return tool({
    description:
      "Propose project details and open issues in Hebrew. Use the current baseRevision and stable IDs. For a conflict, cite the two conflicting claims as items and include both item IDs in the issue's dependsOnItemIds. Cite exact quotes from numbered sources using sourceIndex. For repeated quotes supply their UTF-16 start offset. Submit one batch per step.",
    inputSchema: chatProposalSchema,
    outputSchema: chatProposalResultSchema,
    execute: (update, { toolCallId }) =>
      applyChatProposal(session, update, toolCallId),
  })
}
