<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Subagent policy

- Use `gpt-6-luna` at `high` reasoning effort by default.
- For genuinely complex implementation or review, use `gpt-6.2-sol` at `low` or `medium` effort.
- Get explicit user approval before using Astra or any other premium model. Never silently upgrade a subagent model.
- Check the effective model and effort before spawning, including any custom agent overrides. Work directly if the approved configuration is unavailable.
- Run at most two subagents concurrently. Subagents must never delegate to other agents.
- Assign distinct scopes and avoid duplicating investigations or verification.
- Report the actual model and reasoning effort used by each subagent.
