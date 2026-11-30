export type ClipboardKind = "text" | "image" | "link" | "color" | "files"
export type ClipboardFilter = { query?: string; kind?: ClipboardKind; pinnedOnly?: boolean; favoriteOnly?: boolean; groupId?: number }
export type ClipboardGroup = { id: number; name: string }
export type ClipboardDetail = { text: string; image?: string; files: string[] }
export type ClipboardEntry = {
  id: number
  kind: ClipboardKind
  preview: string
  thumbnail?: string
  files: string[]
  createdAt: number
  pinned: boolean
  size: number
  characters: number
  favorite?: boolean
  note?: string
  groupId?: number
}
export type ClipboardState = {
  entries: ClipboardEntry[]
  total: number
  paused: boolean
  keepOpen: boolean
  shortcut: string
  shortcutRegistered: boolean
  groups?: ClipboardGroup[]
}
export interface ClipboardHistoryAPI {
  state(filter?: ClipboardFilter): Promise<ClipboardState>
  copy(id: number, plainText?: boolean): Promise<void>
  paste(id: number, plainText?: boolean): Promise<void>
  pin(id: number): Promise<void>
  favorite(id: number): Promise<void>
  annotate(id: number, note: string, groupId?: number): Promise<void>
  createGroup(name: string): Promise<void>
  removeGroup(id: number): Promise<void>
  detail(id: number): Promise<ClipboardDetail>
  remove(id: number): Promise<void>
  clear(): Promise<void>
  pause(paused: boolean): Promise<void>
  keepOpen(value: boolean): Promise<void>
  close(): Promise<void>
  onChange(callback: () => void): () => void
  onShow(callback: () => void): () => void
}
