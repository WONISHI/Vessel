import { BaseModule } from "@main/modules/base/index"
import { DbService } from "@main/modules/connections/db-service"
import { connectionStore, sshService } from "@main/modules/connections/shared"
import type { SshService } from "@main/modules/connections/ssh-service"
import type { DbConnectionInput, DbConnectOptions, DbTableRef, SshConnectionInput } from "@vessel/type/connections"
import { BrowserWindow, dialog, ipcMain } from "electron"
import { homedir } from "node:os"
import { join } from "node:path"

export class ConnectionsModule extends BaseModule {
  private channels: string[] = []
  private ssh?: SshService
  private db?: DbService

  /** Handles activate events. */
  protected onActivate(): void {
    const store = connectionStore()
    const ssh = (this.ssh = sshService())
    const db = (this.db = new DbService(store, ssh))

    const pick = async (event: Electron.IpcMainInvokeEvent, options: Electron.OpenDialogOptions) => {
      const owner = BrowserWindow.fromWebContents(event.sender)
      const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
      return result.canceled ? null : (result.filePaths[0] ?? null)
    }

    const handlers: Record<string, (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown> = {
      "ssh:list": () => store.listSsh(),
      "ssh:save": (_e, input: SshConnectionInput) => store.saveSsh(input),
      "ssh:delete": (_e, id: string) => store.deleteSsh(id),
      "ssh:test": (_e, input: SshConnectionInput) => ssh.test(input),
      "ssh:forget-host": (_e, id: string) => {
        const record = store.getSsh(id)
        if (record) store.forgetHost(record.host, record.port)
      },
      "ssh:pick-key": (e) => pick(e, { title: "选择私钥文件", defaultPath: join(homedir(), ".ssh"), properties: ["openFile", "showHiddenFiles"] }),
      "ssh:open": (e, id: string, cols: number, rows: number, secret?: string) => {
        const sender = e.sender
        return ssh.openShell(id, cols, rows, secret, (sessionId, channel, payload) => { if (!sender.isDestroyed()) sender.send(channel, { sessionId, ...payload }) })
      },
      "ssh:write": (_e, sessionId: string, data: string) => ssh.write(sessionId, String(data)),
      "ssh:resize": (_e, sessionId: string, cols: number, rows: number) => ssh.resize(sessionId, cols, rows),
      "ssh:close": (_e, sessionId: string) => ssh.close(sessionId),

      "db:list": () => store.listDb(),
      "db:save": (_e, input: DbConnectionInput) => store.saveDb(input),
      "db:delete": (_e, id: string) => store.deleteDb(id),
      "db:test": (_e, input: DbConnectionInput, options: DbConnectOptions) => db.test(input, options ?? {}),
      "db:pick-file": (e) => pick(e, { title: "选择 SQLite 数据库文件", properties: ["openFile"], filters: [{ name: "SQLite", extensions: ["db", "sqlite", "sqlite3", "db3"] }, { name: "所有文件", extensions: ["*"] }] }),
      "db:connect": (_e, id: string, options: DbConnectOptions) => db.connect(id, options ?? {}),
      "db:disconnect": (_e, sessionId: string) => db.disconnect(sessionId),
      "db:databases": (_e, sessionId: string) => db.listDatabases(sessionId),
      "db:tables": (_e, sessionId: string, database?: string) => db.listTables(sessionId, database),
      "db:columns": (_e, sessionId: string, ref: DbTableRef) => db.columns(sessionId, ref),
      "db:query": (_e, sessionId: string, sql: string, database?: string) => db.query(sessionId, sql, database),
      "db:table-page": (_e, sessionId: string, ref: DbTableRef, limit: number, offset: number) => db.tablePage(sessionId, ref, limit, offset),
      "db:delete-rows": (_e, sessionId: string, ref: DbTableRef, keyColumns: string[], keys: unknown[][]) => db.deleteRows(sessionId, ref, keyColumns, keys),
      "db:update-row": (_e, sessionId: string, ref: DbTableRef, keyColumns: string[], key: unknown[], changes: Record<string, unknown>) => db.updateRow(sessionId, ref, keyColumns, key, changes)
    }

    for (const [channel, handler] of Object.entries(handlers)) {
      ipcMain.handle(channel, (event, ...args) => handler(event, ...args))
      this.channels.push(channel)
    }
  }

  /** Handles dispose events. */
  protected onDispose(): void {
    for (const channel of this.channels) ipcMain.removeHandler(channel)
    this.channels = []
    void this.db?.dispose()
    this.ssh?.dispose()
    this.db = undefined
    this.ssh = undefined
  }
}
