import { Guest } from '@/pages/browser/components/guest'
import type { BrowserPageModel } from './hooks/use-browser-page'
import { focusActivity } from '@/features/activity-dock/state'
import { useCallback } from 'react'

type GuestModel = Pick<BrowserPageModel, 'allTabs' | 'activatedTabs' | 'privateWindow' | 'tab' | 'registerView' | 'update' | 'split' | 'setActive' | 'setInput' | 'lastActivation'>

/** Keep webviews in a stable DOM order: moving an Electron webview reloads its guest. Split panes are laid out side by side by the flex row. */
export function BrowserGuestViews({ b, visible, interactive = true }: { b: GuestModel; visible: boolean; interactive?: boolean }) {
  const inSplit = (id: string) => !!b.split && (id === b.split.left || id === b.split.right)
  const onGuestFocus = useCallback((id: string) => {
    if (!interactive) return
    focusActivity('browser')
    if (!b.split || (id !== b.split.left && id !== b.split.right) || id === b.tab.id) return
    if (Date.now() - b.lastActivation.current < 500) return
    b.setActive(id); b.setInput(null)
  }, [interactive, b.split, b.tab.id, b.lastActivation, b.setActive, b.setInput])
  return b.allTabs
    .filter(item => (item.url || item.back || item.forward) && !item.frozen && (b.activatedTabs.has(item.id) || inSplit(item.id)))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    .map(item => <Guest
      key={item.id}
      tab={item}
      partition={b.privateWindow?.tabs.some(entry => entry.id === item.id) ? b.privateWindow.partition : undefined}
      visible={visible && (item.id === b.tab.id || inSplit(item.id)) && !!item.url}
      register={b.registerView}
      update={b.update}
      paneActive={inSplit(item.id) && item.id === b.tab.id}
      splitSide={b.split ? (item.id === b.split.left ? 'left' : item.id === b.split.right ? 'right' : undefined) : undefined}
      onFocus={onGuestFocus}
    />)
}
