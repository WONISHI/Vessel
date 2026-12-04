import { setLayoutPreferences, useLayoutPreferences } from '../layout/preferences'
import { usePageFullscreenActive } from '../layout/page-fullscreen'

export function setActivityBarCollapsed(value: boolean) {
  setLayoutPreferences({ activityBarCollapsed: value })
}

/** Shared by every page's activity bar and title bar controls. */
export function useActivityBarCollapsed() {
  const collapsed = useLayoutPreferences().activityBarCollapsed
  const fullscreen = usePageFullscreenActive()
  return collapsed || fullscreen
}
