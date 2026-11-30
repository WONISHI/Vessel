import type { ApiCollectionRecord, ApiCookieRecord, ApiEnvironmentRecord, ApiHistoryRecord, ApiImportPayload, ApiOrderItem, ApiRequestRecord, ApiResponseData, ApiRunConfig, ApiRunEvent, ApiRunResult, ApiScriptEvent, ApiScriptRecord, ApiScriptResult, ApiScriptRunConfig, ApiSendOptions } from "@vessel/type"
import { ipcRenderer } from "electron"

export const apiClientAPI = {
  /** Sends send. */
  send: (options: ApiSendOptions): Promise<ApiResponseData> => ipcRenderer.invoke("api-client:send", options),

  /** Runs a batch of saved requests; progress arrives through onRunEvent. */
  runBatch: (runId: string, config: ApiRunConfig): Promise<ApiRunResult> => ipcRenderer.invoke("api-client:runner:run", runId, config),
  /** Runs a use()/queue() script; progress arrives through onScriptEvent. */
  runScript: (runId: string, config: ApiScriptRunConfig): Promise<ApiScriptResult> => ipcRenderer.invoke("api-client:script:run", runId, config),
  cancelScript: (runId: string): Promise<void> => ipcRenderer.invoke("api-client:script:cancel", runId),
  onScriptEvent: (callback: (event: ApiScriptEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, value: ApiScriptEvent) => callback(value)
    ipcRenderer.on("api-client:script:event", handler)
    return () => ipcRenderer.removeListener("api-client:script:event", handler)
  },
  listScripts: (): Promise<ApiScriptRecord[]> => ipcRenderer.invoke("api-client:scripts:list"),
  saveScript: (record: ApiScriptRecord): Promise<ApiScriptRecord> => ipcRenderer.invoke("api-client:scripts:save", record),
  deleteScript: (id: string): Promise<ApiScriptRecord[]> => ipcRenderer.invoke("api-client:scripts:delete", id),
  cancelRun: (runId: string): Promise<void> => ipcRenderer.invoke("api-client:runner:cancel", runId),
  onRunEvent: (listener: (event: ApiRunEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ApiRunEvent) => listener(payload)
    ipcRenderer.on("api-client:runner:event", handler)
    return () => ipcRenderer.removeListener("api-client:runner:event", handler)
  },

  /** Collections, requests, history and environments in a single round trip. */
  bootstrap: (): Promise<{ collections: ApiCollectionRecord[]; requests: ApiRequestRecord[]; history: ApiHistoryRecord[]; environments: ApiEnvironmentRecord[]; scripts: ApiScriptRecord[] }> => ipcRenderer.invoke("api-client:bootstrap"),

  /** Lists collections. */
  listCollections: (): Promise<ApiCollectionRecord[]> => ipcRenderer.invoke("api-client:collections:list"),

  /** Saves collection. */
  saveCollection: (data: { id: string; name: string; parentId?: string | null }): Promise<ApiCollectionRecord[]> => ipcRenderer.invoke("api-client:collections:save", data),

  /** Deletes collection. */
  deleteCollection: (id: string): Promise<ApiCollectionRecord[]> => ipcRenderer.invoke("api-client:collections:delete", id),

  /** Lists requests. */
  listRequests: (collectionId?: string): Promise<ApiRequestRecord[]> => ipcRenderer.invoke("api-client:requests:list", collectionId),

  /** Saves request. */
  saveRequest: (record: ApiRequestRecord): Promise<ApiRequestRecord> => ipcRenderer.invoke("api-client:requests:save", record),

  /** Deletes request. */
  deleteRequest: (id: string): Promise<void> => ipcRenderer.invoke("api-client:requests:delete", id),
  duplicateRequest: (id: string): Promise<ApiRequestRecord> => ipcRenderer.invoke("api-client:requests:duplicate", id),
  reorder: (items: ApiOrderItem[]): Promise<void> => ipcRenderer.invoke("api-client:reorder", items),
  importItems: (payload: ApiImportPayload): Promise<void> => ipcRenderer.invoke("api-client:import", payload),
  listCookies: (): Promise<ApiCookieRecord[]> => ipcRenderer.invoke("api-client:cookies:list"),
  deleteCookies: (filter?: { domain: string; path?: string; name?: string }): Promise<ApiCookieRecord[]> => ipcRenderer.invoke("api-client:cookies:delete", filter),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke("api-client:pick-file"),
  saveFile: (name: string, content: string, encoding?: "text" | "base64"): Promise<boolean> => ipcRenderer.invoke("api-client:save-file", name, content, encoding),

  /** Lists history. */
  listHistory: (limit?: number): Promise<ApiHistoryRecord[]> => ipcRenderer.invoke("api-client:history:list", limit),

  /** Clears history. */
  deleteHistoryRequest: (method: string, url: string): Promise<void> => ipcRenderer.invoke("api-client:history:delete-request", method, url),
  clearHistory: (): Promise<void> => ipcRenderer.invoke("api-client:history:clear"),

  /** Deletes history. */
  deleteHistory: (id: number): Promise<void> => ipcRenderer.invoke("api-client:history:delete", id),

  /** Lists environments. */
  listEnvironments: (): Promise<ApiEnvironmentRecord[]> => ipcRenderer.invoke("api-client:environments:list"),

  /** Saves environment. */
  saveEnvironment: (env: ApiEnvironmentRecord): Promise<ApiEnvironmentRecord[]> => ipcRenderer.invoke("api-client:environments:save", env),

  /** Sets active environment. */
  setActiveEnvironment: (id: string | null): Promise<ApiEnvironmentRecord[]> => ipcRenderer.invoke("api-client:environments:set-active", id),

  /** Deletes environment. */
  deleteEnvironment: (id: string): Promise<ApiEnvironmentRecord[]> => ipcRenderer.invoke("api-client:environments:delete", id)
}
