import { Guest } from '@/pages/browser/components/guest'
import type { BrowserPageModel } from './hooks/use-browser-page'

type GuestModel = Pick<BrowserPageModel, 'allTabs' | 'activatedTabs' | 'privateWindow' | 'tab' | 'registerView' | 'update' | 'split' | 'setActive' | 'setInput' | 'lastActivation'>

/** Keep webviews in a stable DOM order: moving an Electron webview reloads its guest. Split panes are laid out side by side by the flex row. */
export function BrowserGuestViews({ b, visible }: { b: GuestModel; visible: boolean }) {
  const inSplit = (id: string) => !!b.split && (id === b.split.left || id === b.split.right)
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
      onFocus={inSplit(item.id) && item.id !== b.tab.id ? (id) => {
        // A guest regaining focus right after the user picked a pane in the tab strip must not flip the choice back.
        if (Date.now() - b.lastActivation.current < 500) return
        b.setActive(id); b.setInput(null)
      } : undefined}
    />)
}
