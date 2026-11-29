/** Strips Electron's IPC wrapper from error messages. */
export const connectionError = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+':\s*/, "").replace(/^(?:Error:\s*)+/, "").trim()
