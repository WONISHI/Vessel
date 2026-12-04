import { ipcRenderer } from "electron"
import type { PerformanceSnapshot, SystemInfo } from "@vessel/type"

export const welcomeAPI = {
  getWorkspaceSession: <T>(key: string): Promise<T | null> => ipcRenderer.invoke("workspace-session:get", key),
  setWorkspaceSession: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke("workspace-session:set", key, value),
  getSystemInfo: (): Promise<SystemInfo> => ipcRenderer.invoke("system:info"),
  getPerformanceSnapshot: (): Promise<PerformanceSnapshot> => ipcRenderer.invoke("performance:snapshot"),
  optimizeMemory: (): Promise<{ beforeBytes: number; afterBytes: number; targets: number; failed: number }> => ipcRenderer.invoke("performance:optimizeMemory"),
  scanWorkspaceActivity: (root: string): Promise<Record<string, { date: string; create: number; update: number; delete: number }>> => ipcRenderer.invoke("workspace:scanActivity", root),
  /** Reads workspace directory. */
  readWorkspaceDirectory: (root: string, directory: string, options?: { includeIgnored?: boolean; respectGitIgnore?: boolean; hideAttachmentFolders?: boolean; metadata?: boolean }) => ipcRenderer.invoke("workspace:readDirectory", root, directory, options),
  /**
   * 选择文件夹，并将工作区打开信息保存到数据库。
   */
  pickDirectory: (): Promise<{ name: string; path: string } | null> => ipcRenderer.invoke("dialog:pickDirectory"),
  openDirectory: async () => {
    const workspace = await ipcRenderer.invoke("dialog:openDirectory")

    if (!workspace) return null

    return ipcRenderer.invoke("workspace:recordOpened", workspace)
  },

  /** 获取最近打开的工作区。 */
  getRecentWorkspaces: (limit = 10) => ipcRenderer.invoke("workspace:listRecent", limit),

  /** 获取指定工作区的打开历史。 */
  getWorkspaceOpenRecords: (workspaceId: number, limit = 100) => ipcRenderer.invoke("workspace:listOpenRecords", workspaceId, limit),

  /** 获取当前设备信息。 */
  getCurrentDevice: () => ipcRenderer.invoke("device:getCurrent"),

  /** 读取一项应用状态。 */
  getAppState: <T>(key: string): Promise<T | null> => ipcRenderer.invoke("app-state:get", key),

  /** 保存或覆盖一项应用状态。 */
  setAppState: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke("app-state:set", key, value),

  /** 删除一项应用状态。 */
  deleteAppState: (key: string): Promise<boolean> => ipcRenderer.invoke("app-state:delete", key),

  /** 获取本地数据库信息。 */
  listStorageTables: () => ipcRenderer.invoke("storage:listTables"),

  /** Reads storage table. */
  readStorageTable: (name: string, page = 1, keyword = "", pageSize = 50) => ipcRenderer.invoke("storage:readTable", name, page, keyword, pageSize),

  /** Returns storage info. */
  getStorageInfo: () => ipcRenderer.invoke("storage:getInfo")
}
