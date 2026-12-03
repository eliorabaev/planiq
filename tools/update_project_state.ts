import { tool } from "ai"

import {
  applyProjectUpdate,
  projectUpdateResultSchema,
  projectUpdateSchema,
  replayProjectSession,
  type ProjectSession,
} from "@/lib/project-state"

export function createUpdateProjectStateTool(
  session: ProjectSession = replayProjectSession([])
) {
  return tool({
    description: `Record new or changed project details. Use stable snake_case keys, including title and domain when useful. Supply a short Hebrew label and value for each entry. For an explicit answer, copy the user's entire answer verbatim as the value. For an unresolved field, use open and describe what is missing. Use proposed for inferred details.`,
    inputSchema: projectUpdateSchema,
    outputSchema: projectUpdateResultSchema,
    execute: (update) => applyProjectUpdate(session, update),
  })
}
