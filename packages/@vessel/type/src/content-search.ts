export const CONTENT_SEARCH_DEFAULT_LIMIT = 20000
export const CONTENT_SEARCH_MAX_LIMIT = 1000000

export interface ContentSearchOptions {
  requestId?: string
  root: string
  query: string
  /** Files and directories within root; empty means the entire root. */
  paths?: string[]
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  include?: string
  exclude?: string
  includeIgnored?: boolean
  /** Maximum displayed occurrences; truncation is explicit and the process stops at this bound. */
  maxResults?: number
}

export interface ContentMatch {
  path: string
  relativePath: string
  line: number
  column: number
  text: string
  ranges: { start: number; end: number }[]
}

export interface ContentSearchResult {
  matches: ContentMatch[]
  truncated: boolean
}

export interface ContentSearchProgress {
  requestId: string
  matches: ContentMatch[]
}
