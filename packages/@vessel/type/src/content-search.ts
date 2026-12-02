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
