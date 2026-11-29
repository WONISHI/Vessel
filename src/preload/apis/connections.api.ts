import type { DbColumnInfo, DbConnectionInput, DbConnectionRecord, DbConnectOptions, DbQueryResult, DbTablePage, DbTableInfo, DbTableRef, SshCloseEvent, SshConnectionInput, SshConnectionRecord, SshDataEvent } from "@vessel/type"
import { ipcRenderer } from "electron"

const listen = <T,>(channel: string, callback: (event: T) => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

export const connectionsAPI = {
  listSsh: (): Promise<SshConnectionRecord[]> => ipcRenderer.invoke("ssh:list"),
  saveSsh: (input: SshConnectionInput): Promise<SshConnectionRecord[]> => ipcRenderer.invoke("ssh:save", input),
  deleteSsh: (id: string): Promise<SshConnectionRecord[]> => ipcRenderer.invoke("ssh:delete", id),
  testSsh: (input: SshConnectionInput): Promise<void> => ipcRenderer.invoke("ssh:test", input),
  forgetSshHost: (id: string): Promise<void> => ipcRenderer.invoke("ssh:forget-host", id),
  pickSshKey: (): Promise<string | null> => ipcRenderer.invoke("ssh:pick-key"),
  openSsh: (id: string, cols: number, rows: number, secret?: string): Promise<string> => ipcRenderer.invoke("ssh:open", id, cols, rows, secret),
  writeSsh: (sessionId: string, data: string): Promise<void> => ipcRenderer.invoke("ssh:write", sessionId, data),
  resizeSsh: (sessionId: string, cols: number, rows: number): Promise<void> => ipcRenderer.invoke("ssh:resize", sessionId, cols, rows),
  closeSsh: (sessionId: string): Promise<void> => ipcRenderer.invoke("ssh:close", sessionId),
  onSshData: (callback: (event: SshDataEvent) => void) => listen("ssh:data", callback),
  onSshClose: (callback: (event: SshCloseEvent) => void) => listen("ssh:close", callback),

  listDb: (): Promise<DbConnectionRecord[]> => ipcRenderer.invoke("db:list"),
  saveDb: (input: DbConnectionInput): Promise<DbConnectionRecord[]> => ipcRenderer.invoke("db:save", input),
  deleteDb: (id: string): Promise<DbConnectionRecord[]> => ipcRenderer.invoke("db:delete", id),
  testDb: (input: DbConnectionInput, options?: DbConnectOptions): Promise<void> => ipcRenderer.invoke("db:test", input, options),
  pickDbFile: (): Promise<string | null> => ipcRenderer.invoke("db:pick-file"),
  connectDb: (id: string, options?: DbConnectOptions): Promise<{ sessionId: string; database: string }> => ipcRenderer.invoke("db:connect", id, options),
  disconnectDb: (sessionId: string): Promise<void> => ipcRenderer.invoke("db:disconnect", sessionId),
  dbDatabases: (sessionId: string): Promise<string[]> => ipcRenderer.invoke("db:databases", sessionId),
  dbTables: (sessionId: string, database?: string): Promise<DbTableInfo[]> => ipcRenderer.invoke("db:tables", sessionId, database),
  dbColumns: (sessionId: string, ref: DbTableRef): Promise<DbColumnInfo[]> => ipcRenderer.invoke("db:columns", sessionId, ref),
  dbQuery: (sessionId: string, sql: string, database?: string): Promise<DbQueryResult> => ipcRenderer.invoke("db:query", sessionId, sql, database),
  dbTablePage: (sessionId: string, ref: DbTableRef, limit: number, offset: number): Promise<DbTablePage> => ipcRenderer.invoke("db:table-page", sessionId, ref, limit, offset),
  dbDeleteRows: (sessionId: string, ref: DbTableRef, keyColumns: string[], keys: unknown[][]): Promise<number> => ipcRenderer.invoke("db:delete-rows", sessionId, ref, keyColumns, keys),
  dbUpdateRow: (sessionId: string, ref: DbTableRef, keyColumns: string[], key: unknown[], changes: Record<string, unknown>): Promise<number> => ipcRenderer.invoke("db:update-row", sessionId, ref, keyColumns, key, changes)
}
