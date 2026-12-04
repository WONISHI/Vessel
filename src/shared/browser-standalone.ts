export type StandaloneBrowserTab = { id: string; url: string; title: string; zoom: number; favicon?: string; faviconColor?: string }
export type BrowserDetachRequest = { tab: StandaloneBrowserTab; guestId?: number; private?: boolean }
export type StandaloneBrowserState = { tab: StandaloneBrowserTab; privatePartition?: string }
