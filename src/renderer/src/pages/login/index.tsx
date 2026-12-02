import { toast } from '@/components/ui/sonner'
import { useState } from 'react'
import type { WorkspaceData } from '@vessel/type'
import { enterLocalSession } from '@/router/startup-entry'
import { readLastProjectPage } from '@/router/route-persistence'
import { useSearchParams } from 'react-router-dom'
import { useRouter } from '@vessel/react-router'
import { EntryShell } from '@/components/entry-shell'
import { Database, RefreshCw, ShieldCheck } from 'lucide-react'
import { DatabaseSyncSettings } from '@/pages/settings/components/database-sync-settings'

export default function LoginPage() {
  const router = useRouter()
  const [entering, setEntering] = useState(false)
  const enterLocal = async () => {
    if (entering) return
    setEntering(true)
    try {
      // A fresh login page already uses the local domain; do not wait for remote preconnection.
      const [workspace, projectPage] = await Promise.all([
        window.electronAPI.getAppState<WorkspaceData>('workspace-last').then(saved => saved ?? window.electronAPI.getAppState<WorkspaceData>('welcome:lastWorkspace')),
        readLastProjectPage()
      ])
      enterLocalSession()
      const hasWorkspace = typeof workspace?.path === 'string' && !!workspace.path.trim()
      if (hasWorkspace) {
        localStorage.setItem('app_current_workspace', JSON.stringify(workspace))
      } else {
        localStorage.removeItem('app_current_workspace')
      }
      await router.replace(projectPage ?? (hasWorkspace ? '/editor' : '/'))
    } catch (error) { toast.error('进入本地工作区失败', { description: String(error) }) }
    finally { setEntering(false) }
  }
  const [params] = useSearchParams()
  return <EntryShell tagline="本地优先，按需同步" chips={[{ icon: ShieldCheck, text: "按账号与设备隔离" }, { icon: Database, text: "数据保存在你选择的地方" }, { icon: RefreshCw, text: "按需同步" }]}>
    <DatabaseSyncSettings standaloneLogin onUseLocal={() => { void enterLocal() }} localEntering={entering} initialMode={params.get("mode") === "register" ? "register" : "login"} onAddUserDomain={() => { void router.push("/login/user-domain") }} onAuthenticated={() => { void router.replace("/") }} />
  </EntryShell>
}
