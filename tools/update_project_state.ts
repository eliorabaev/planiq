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
      "Propose project details and open issues in Hebrew. Use the current baseRevision, new stable IDs for new entries, and dependsOnItemIds for conclusions that rely on other items. Cite exact quotes from the numbered source records using sourceIndex. For repeated quotes supply their UTF-16 start offset. Submit one batch per step.",
    inputSchema: chatProposalSchema,
    outputSchema: chatProposalResultSchema,
    execute: (update, { toolCallId }) =>
      applyChatProposal(session, update, toolCallId),
  })
}
