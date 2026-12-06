type LogLevel = "info" | "warn"

function isLoggingEnabled() {
  if (process.env.PLANIQ_DEBUG_LOGS === "1") return true
  // Suppress noise during automated node:test runs unless explicitly enabled.
  return !process.execArgv.includes("--test") && !process.env.NODE_TEST_CONTEXT
}

/**
 * Emits a structured server-side diagnostic log entry (visible in local dev
 * and server logs) without using console.log or exposing sensitive values.
 */
export function logEvent(
  level: LogLevel,
  event: string,
  details: Record<string, unknown>
): void {
  if (!isLoggingEnabled()) return
  const line = `[planiq] ${level.toUpperCase()} ${event} ${JSON.stringify(details)}`
  if (level === "warn") console.warn(line)
  else console.info(line)
}
