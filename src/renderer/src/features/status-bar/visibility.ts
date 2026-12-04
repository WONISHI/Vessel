import { setLayoutPreferences, useLayoutPreferences } from '../layout/preferences'
import { usePageFullscreenActive } from '../layout/page-fullscreen'

export function setStatusBarVisible(value: boolean) {
  setLayoutPreferences({ statusBarVisible: value })
}

export function useStatusBarVisible() {
  const visible = useLayoutPreferences().statusBarVisible
  const fullscreen = usePageFullscreenActive()
  return visible && !fullscreen
}
