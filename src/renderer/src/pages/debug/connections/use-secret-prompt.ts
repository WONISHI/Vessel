import { useCallback, useState } from "react"

export interface SecretRequest {
  title: string
  description: string
  resolve: (secret: string | null) => void
}

/** Promise-based password prompt; render `<SecretDialog request onResolve>` with the returned state. */
export function useSecretPrompt() {
  const [request, setRequest] = useState<SecretRequest | null>(null)
  const ask = useCallback((title: string, description: string) => new Promise<string | null>((resolve) => setRequest({ title, description, resolve })), [])
  const settle = useCallback((secret: string | null) => {
    setRequest((current) => { current?.resolve(secret); return null })
  }, [])
  return { request, ask, settle }
}
