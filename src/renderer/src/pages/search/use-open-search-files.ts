import { useEffect, useState } from "react"

export const SEARCH_OPEN_FILES_REQUEST = "vessel:request-search-open-files"
export type SearchOpenFilesRequest = { root: string; provide: (paths: string[]) => void }

/** Read tab metadata from all matching workspaces, including background controllers.
 * This must not load documents, activate tabs, or retain editor instances.
 */
export function useOpenSearchFiles(root: string) {
  const [snapshot, setSnapshot] = useState<{ root: string; paths: string[] }>({ root, paths: [] })
  useEffect(() => {
    const update = () => {
      const paths = new Set<string>()
      window.dispatchEvent(new CustomEvent<SearchOpenFilesRequest>(SEARCH_OPEN_FILES_REQUEST, {
        detail: { root, provide: files => files.forEach(path => paths.add(path)) }
      }))
      const next = [...paths]
      setSnapshot(previous => previous.root === root && previous.paths.length === next.length && previous.paths.every((path, index) => path === next[index]) ? previous : { root, paths: next })
    }
    update()
    window.addEventListener("vessel:file-menu-refresh", update)
    return () => window.removeEventListener("vessel:file-menu-refresh", update)
  }, [root])
  return snapshot.root === root ? snapshot.paths : []
}
