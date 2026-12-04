import type { WorkspaceGraph } from "../../../packages/@vessel/workspace/src/graph/types"
import type { BaseQueryResult } from "@vessel/obsidian/bases"
import type { JsonShareInfo, CodeDefinition, CodeDefinitionRequest, CodeDiagnostic, ContentSearchOptions, ContentSearchProgress, ContentSearchResult, ImageFile, ProjectDiagnosticsRequest, ProjectDiagnosticsResult, ProjectLanguageRequest, ProjectLanguageResult, ProjectEditWrite } from "@vessel/type"
import { ipcRenderer } from "electron"

/** 向渲染进程提供受控的文件 IPC 接口，不暴露 Node 文件系统对象。 */
export const filesAPI = {
  generatePicsumImage: (options: import("../../shared/picsum").PicsumSpec): Promise<import("../../shared/picsum").PicsumImage> => ipcRenderer.invoke("image:picsum", options),
  exportPicsumImages: (images: import("../../shared/picsum").PicsumImage[]): Promise<string | null> => ipcRenderer.invoke("image:picsum-export", images),
  startJsonShare: (content: string, document?: string): Promise<JsonShareInfo> => ipcRenderer.invoke("json-share:start", content, document),
  getJsonShare: (document?: string): Promise<JsonShareInfo | null> => ipcRenderer.invoke("json-share:status", document),
  stopJsonShare: (document?: string): Promise<void> => ipcRenderer.invoke("json-share:stop", document),
  readWorkspaceGraph: (root: string, requestId?: string): Promise<WorkspaceGraph> => ipcRenderer.invoke("workspace:graph", root, requestId),
  onWorkspaceGraphProgress: (callback: (value: { root: string; requestId?: string; graph: WorkspaceGraph }) => void) => {
    const listener = (_event: unknown, value: { root: string; requestId?: string; graph: WorkspaceGraph }) => callback(value)
    ipcRenderer.on("workspace:graph-progress", listener)
    return () => { ipcRenderer.removeListener("workspace:graph-progress", listener) }
  },
  cancelWorkspaceGraph: (): Promise<void> => ipcRenderer.invoke("workspace:graph-cancel"),
  sourceProjectPick: (): Promise<string | null> => ipcRenderer.invoke("source-project:pick"),
  sourceProjectStart: (options: { root: string; config?: string; mode?: string; port?: number }) => ipcRenderer.invoke("source-project:start", options),
  sourceProjectStatus: () => ipcRenderer.invoke("source-project:status"),
  sourceProjectStop: (): Promise<void> => ipcRenderer.invoke("source-project:stop"),
  shareFilesToWechat: (root: string, paths: string[]): Promise<{ opened: boolean }> => ipcRenderer.invoke("file:share-wechat", root, paths),
  /** Parses and queries an Obsidian Base against the current workspace. */
  queryBase: (root: string, path: string, viewIndex?: number): Promise<BaseQueryResult> => ipcRenderer.invoke("obsidian:query-base", root, path, viewIndex),
  /** Performs the search content operation. */
  searchContent: (options: ContentSearchOptions): Promise<ContentSearchResult> => ipcRenderer.invoke("search:content", options),
  replaceSearchContent: (root: string, edits: ProjectEditWrite[]): Promise<void> => ipcRenderer.invoke("search:replace", root, edits),

  /** Cancels content search. */
  onContentSearchProgress: (callback: (progress: ContentSearchProgress) => void): (() => void) => {
    const listener = (_event: unknown, progress: ContentSearchProgress) => callback(progress)
    ipcRenderer.on("search:progress", listener)
    return () => { ipcRenderer.removeListener("search:progress", listener) }
  },
  cancelContentSearch: (): void => ipcRenderer.send("search:cancel"),

  /** Performs the pick search folder operation. */
  pickSearchFolder: (): Promise<string | null> => ipcRenderer.invoke("search:pick-folder"),

  /** Copies image. */
  copyImage: (source: string): Promise<void> => ipcRenderer.invoke("image:copy", source),

  getCodeDefinitions: (request: CodeDefinitionRequest): Promise<CodeDefinition[]> => ipcRenderer.invoke("code:definitions", request),

  /** Returns code diagnostics. */
  getCodeDiagnostics: (path: string, content: string): Promise<CodeDiagnostic[]> => ipcRenderer.invoke("code:diagnostics", path, content),
  formatVueFile: (path: string, source: string, options: { tabSize: number; insertSpaces: boolean }): Promise<string> => ipcRenderer.invoke("code:format-vue", path, source, options),
  formatCodeFile: (path: string, source: string, options: { tabSize: number; insertSpaces: boolean }): Promise<string | null> => ipcRenderer.invoke("code:format-file", path, source, options),
  getProjectDiagnostics: (request: ProjectDiagnosticsRequest): Promise<ProjectDiagnosticsResult> => ipcRenderer.invoke("code:project-diagnostics", request),
  getProjectLanguage: (request: ProjectLanguageRequest): Promise<ProjectLanguageResult> => ipcRenderer.invoke("code:project-language", request),
  applyProjectEdits: (root: string, edits: ProjectEditWrite[]): Promise<void> => ipcRenderer.invoke("code:apply-project-edits", root, edits),

  /** Reads clipboard image. */
  readClipboardImage: (): Promise<string | null> => ipcRenderer.invoke("image:clipboard"),

  /** Saves content. */
  saveContent: (path: string, content: string): Promise<void> => ipcRenderer.invoke("file:saveContent", path, content),

  /** Reads wiki link. */
  readWikiLink: (root: string, target: string): Promise<{ path: string; content: string }> => ipcRenderer.invoke("obsidian:readWikiLink", root, target),

  /** Performs the reveal workspace file operation. */
  restoreWorkspaceTabs: (root: string, paths: string[]): Promise<Record<string, string | null>> => ipcRenderer.invoke("workspace:restoreTabs", root, paths),
  openProjectInEditor: (root: string, filePath?: string): Promise<string> => ipcRenderer.invoke("workspace:openInEditor", root, filePath),
  revealWorkspaceFile: (root: string, path: string): Promise<void> => ipcRenderer.invoke("workspace:revealFile", root, path),

  /** Reads image file. */
  readImageFile: (root: string, path: string): Promise<ImageFile> => ipcRenderer.invoke("image:readFile", root, path),
  /** 读取指定绝对路径的 UTF-8 文本，读取失败时 Promise 拒绝。 */
  saveObsidianImage: (root: string, documentPath: string, source: { bytes?: Uint8Array; url?: string; path?: string }): Promise<{ name: string; path: string; reference: string }> => ipcRenderer.invoke("obsidian:saveImage", root, documentPath, source),

  /** Reads obsidian image. */
  resolveObsidianImage: (root: string, documentPath: string, reference: string): Promise<string> => ipcRenderer.invoke("obsidian:resolveImage", root, documentPath, reference),
  prepareDeleteObsidianImage: (root: string, documentPath: string, reference: string): Promise<string> => ipcRenderer.invoke("obsidian:prepareDeleteImage", root, documentPath, reference),
  deleteObsidianImage: (root: string, documentPath: string, reference: string, confirmedPath: string): Promise<boolean> => ipcRenderer.invoke("obsidian:deleteImage", root, documentPath, reference, confirmedPath),
  getObsidianImageResource: (root: string, documentPath: string, reference: string): Promise<string> => ipcRenderer.invoke("obsidian:imageResource", root, documentPath, reference),
  collectMarkdownImages: (root: string, documentPath: string): Promise<string[]> => ipcRenderer.invoke("obsidian:collectImages", root, documentPath),
  readObsidianImage: (root: string, documentPath: string, reference: string): Promise<string> => ipcRenderer.invoke("obsidian:readImage", root, documentPath, reference),

  /** Performs the transfer workspace files operation. */
  transferWorkspaceFiles: (root: string, paths: string[], destination: string, external: boolean, duplicate?: boolean): Promise<{ source: string; target: string }[]> => ipcRenderer.invoke("workspace:transferFiles", root, paths, destination, external, duplicate),
  readClipboardFiles: (): Promise<string[]> => ipcRenderer.invoke("workspace:clipboardFiles"),
  copyWorkspaceFiles: (root: string, paths: string[]): Promise<void> => ipcRenderer.invoke("workspace:copyFiles", root, paths),
  pasteWorkspaceFiles: (root: string, destination: string): Promise<{ source: string; target: string }[]> => ipcRenderer.invoke("workspace:pasteFiles", root, destination),

  /** Performs the mutate workspace file operation. */
  mutateWorkspaceFile: (root: string, path: string, name?: string): Promise<string> => ipcRenderer.invoke("workspace:mutateFile", root, path, name),

  /** Creates workspace entry. */
  createWorkspaceEntry: (root: string, parent: string, name: string, kind: "file" | "directory") => ipcRenderer.invoke("workspace:createEntry", root, parent, name, kind),

  /** Opens external. */
  openExternal: (href: string): Promise<void> => ipcRenderer.invoke("link:openExternal", href),

  /** Reads content. */
  readContent: (path: string): Promise<string> => ipcRenderer.invoke("file:readContent", path)
}
