import { useCallback, useState } from "react"
import { toast } from "@/components/ui/sonner"
import { cleanGitErrorMessage } from "@/pages/git/utils"

/** Clone flow state: choose the destination folder first, then the dialog collects the address and branch. */
export function useGitClone() {
  const [cloneParent, setCloneParent] = useState<string | null>(null)
  const startClone = useCallback(async () => {
    try {
      const folder = await window.electronAPI.git.pickCloneDirectory()
      if (folder) setCloneParent(folder)
    } catch (error) { toast.error("选择文件夹失败", { description: cleanGitErrorMessage(error) }) }
  }, [])
  const closeClone = useCallback(() => setCloneParent(null), [])
  return { cloneParent, startClone, closeClone }
}
