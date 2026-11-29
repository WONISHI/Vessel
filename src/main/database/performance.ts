/** Slow database phases only; never include SQL parameters, account IDs or connection secrets. */
export function reportDatabaseTiming(phase: string, started: number, details: Record<string, number | string> = {}) {
  const durationMs = Math.round(performance.now() - started)
  if (durationMs >= 250) console.info('[database-performance]', { phase, durationMs, ...details })
}
export async function measureDatabasePhase<T>(phase: string, action: () => Promise<T>): Promise<T> {
  const started = performance.now()
  try { return await action() }
  finally { reportDatabaseTiming(phase, started) }
}
