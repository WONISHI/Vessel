import { FileIconScope } from "@/features/file-icons/state"
import { WorkspaceActivityContext, useWorkspaceActivityTracker } from "@/components/workspace/hooks/useWorkspaceActivity"
import Layout from "@/components/layout/index"
import LayoutAside from "@/components/workspace/components/layout-aside/index"
import LayoutMain from "@/components/workspace/components/layout-main/index"
import { WorkspaceProvider } from "@/components/workspace/contexts/WorkspaceProvider"
import { useWorkspaceController } from "@/components/workspace/hooks/useWorkspaceController"
import type { WorkspacePageProps } from "@/components/workspace/types/index"
import { ProjectDiagnosticsProvider } from "@/features/project-diagnostics/provider"
import { WorkspaceFullscreenProvider } from "./workspace-fullscreen"
import { useContext, useEffect } from "react"
import { WorkspaceVisible, canEvictDocument } from "./components/layout-main/document-cache"

/** 组装工作区页面，为侧栏、标签栏和路由内容提供共享业务状态。 */
export default function WorkspacePage({ workspace, initialFile, scope = "workspace", active = true, onCacheProtectionChange }: WorkspacePageProps & { initialFile?: string; scope?: "workspace" | "resources"; active?: boolean; onCacheProtectionChange?: (path: string, protectedEditor: boolean) => void }) {
  // 活动页可见不代表其中每个缓存项目可见；两层条件必须合并后传给监听、诊断和文档缓存。
  // 仅设置外层 display:none 不会停止 React effect，曾导致切换项目后后台开销持续累积。
  const visible = useContext(WorkspaceVisible) && active
  const workspaceController = useWorkspaceController(workspace, initialFile, scope, false, visible)
  const protectedEditor = workspaceController.openFiles.some(file => !canEvictDocument(file.path))
  // 与单个文档缓存共用保护规则，避免两处对可安全卸载的文件类型产生不同判断。
  useEffect(() => { onCacheProtectionChange?.(workspace.path, protectedEditor) }, [onCacheProtectionChange, workspace.path, protectedEditor])
  const activity = useWorkspaceActivityTracker(workspace.path)
  const content = (
    <Layout aside={null}>
      <WorkspaceFullscreenProvider active={visible} shortcutEnabled={scope === "workspace"}>
        <LayoutAside resources={scope === "resources"}>
          <LayoutMain resources={scope === "resources"} />
        </LayoutAside>
      </WorkspaceFullscreenProvider>
    </Layout>
  )
  return (
    <WorkspaceVisible.Provider value={visible}>
    <FileIconScope.Provider value={scope}>
    <WorkspaceProvider value={workspaceController}>
      <WorkspaceActivityContext.Provider value={activity}>
        {scope === "resources" ? <ProjectDiagnosticsProvider key={workspace.path} root={workspace.path}>{content}</ProjectDiagnosticsProvider> : content}
      </WorkspaceActivityContext.Provider>
    </WorkspaceProvider>
    </FileIconScope.Provider>
    </WorkspaceVisible.Provider>
  )
}
