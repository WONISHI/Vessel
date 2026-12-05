import { SidebarProvider } from "@/components/ui/sidebar"
import { installScrollShortcuts } from "@/lib/scroll-shortcuts"
import { useEffect, type ReactNode } from "react"

export interface LayoutProps {
  /** Whether this layout owns a sidebar exposed to page tools and shortcuts. */
  sidebarEnabled?: boolean
  /** 页面提供的侧栏区域，不包含业务状态。 */
  aside: ReactNode
  /** 页面提供的主内容区域，例如标签栏和路由出口。 */
  children: ReactNode
}

/** 提供全屏左右布局及溢出边界；具体页面负责导航、数据和交互。 */
export default function Layout({ aside, children, sidebarEnabled = true }: LayoutProps) {
  useEffect(installScrollShortcuts, [])
  return (
    <SidebarProvider sidebarEnabled={sidebarEnabled} className="h-dvh min-h-0 w-full overflow-hidden bg-white text-stone-800">
      {aside}
      {children}
    </SidebarProvider>
  )
}
