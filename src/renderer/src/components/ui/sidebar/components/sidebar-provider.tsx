import { SIDEBAR_COOKIE_MAX_AGE, SIDEBAR_COOKIE_NAME, SIDEBAR_WIDTH_ICON, SidebarContext, SidebarContextProps } from "@/components/ui/sidebar/components/sidebar-shared"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import { matchesShortcut } from "@vessel/utils"
import { useDirectoryTreeSidebarWidth } from "@/features/directory-tree/state"
import * as React from "react"

/** Renders the sidebar provider component. */
export const SidebarProvider = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<"div"> & {
    defaultOpen?: boolean
    open?: boolean
    onOpenChange?: (open: boolean) => void
    sidebarEnabled?: boolean
  }
>(({ defaultOpen = true, open: openProp, onOpenChange: setOpenProp, sidebarEnabled = true, className, style, children, ...props }, ref) => {
  const containerRef = React.useRef<HTMLDivElement>(null)
  React.useImperativeHandle(ref, () => containerRef.current!, [])
  const [width, setWidth] = useDirectoryTreeSidebarWidth()
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = React.useState(false)

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  const [_open, _setOpen] = React.useState(defaultOpen)
  const open = openProp ?? _open

  /** Sets open. */
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === "function" ? value(open) : value
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
      }

      // This sets the cookie to keep the sidebar state.
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
    },
    [setOpenProp, open]
  )

  // Helper to toggle the sidebar.

  /** Toggles sidebar. */
  const toggleSidebar = React.useCallback(() => {
    if (!sidebarEnabled) return
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open)
  }, [isMobile, setOpen, setOpenMobile, sidebarEnabled])

  const ownsPageSidebar = React.useCallback(() => {
    if (!sidebarEnabled || !containerRef.current) return false
    // Embedded layouts and hidden cached pages must not claim another page's sidebar.
    for (let node: HTMLElement | null = containerRef.current; node; node = node.parentElement) {
      if (node.hidden || getComputedStyle(node).display === "none") return false
    }
    return true
  }, [sidebarEnabled])

  React.useEffect(() => {
    const report = (event: Event) => {
      if (!ownsPageSidebar()) return
      const callback = (event as CustomEvent).detail
      if (typeof callback === "function") callback(isMobile ? openMobile : open)
    }
    const change = (event: Event) => {
      if (!ownsPageSidebar()) return
      const expanded = (event as CustomEvent).detail
      if (typeof expanded === "boolean") (isMobile ? setOpenMobile : setOpen)(expanded)
    }
    const reportPage = (event: Event) => {
      if (!ownsPageSidebar()) return
      const callback = (event as CustomEvent).detail
      if (typeof callback === "function") callback(isMobile ? openMobile : open, isMobile ? setOpenMobile : setOpen)
    }
    window.addEventListener("vessel:request-sidebar-state", report)
    window.addEventListener("vessel:set-sidebar-open", change)
    window.addEventListener("vessel:request-page-sidebar-state", reportPage)
    return () => {
      window.removeEventListener("vessel:request-sidebar-state", report)
      window.removeEventListener("vessel:set-sidebar-open", change)
      window.removeEventListener("vessel:request-page-sidebar-state", reportPage)
    }
  }, [isMobile, openMobile, open, setOpen, ownsPageSidebar])

  // Adds a keyboard shortcut to toggle the sidebar.
  React.useEffect(() => {
    /** Handles key down events. */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (matchesShortcut(event, "sidebar") && ownsPageSidebar()) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [toggleSidebar, ownsPageSidebar])

  // We add a state so that we can do data-state="expanded" or "collapsed".
  // This makes it easier to style the sidebar with Tailwind classes.
  const state = open ? "expanded" : "collapsed"

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
      width,
      setWidth
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar, width, setWidth]
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <TooltipProvider delayDuration={0}>
        <div
          style={
            {
              "--sidebar-width": `${width}px`,
              "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
              ...style
            } as React.CSSProperties
          }
          className={cn("group/sidebar-wrapper flex min-h-svh w-full has-[[data-variant=inset]]:bg-sidebar", className)}
          ref={containerRef}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  )
})

SidebarProvider.displayName = "SidebarProvider"
