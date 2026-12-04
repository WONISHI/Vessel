import { scanWorkspaceActivity } from "@main/workspace/activity-scan"
import { slimLastWorkspace } from "./last-workspace"
import { assertDataClient, isRemoteDataActive, onDataDomainChanged, readDataState, writeDataState, runDataOperation } from "@main/database/data-domain"
import { STORAGE_DATABASES } from "@main/database/storage-browser"
import { attachmentFolderOffset } from "@main/modules/files/attachment-library"
import { collectPerformanceSources, createMainMemoryReader } from "./performance-resources"
import { BaseModule } from "@main/modules/base/index"
import { StorageBrowser } from "@main/database/storage-browser"
import { SUPPORTED_EXTENSIONS } from "@main/modules/welcome/constants/index.constant"
import { AppDatabase } from "@main/modules/welcome/database/index.database"
import type { WorkspaceDataInput, WorkspaceFile } from "@main/modules/welcome/index.type"
import { assertStateKey, isWorkspaceData } from "@main/modules/welcome/utils/index.util"
import { generalSettings, isIgnoredEntry, parseIgnoredPatterns } from "@main/settings/settings"
import { app, BrowserWindow, dialog, ipcMain, screen } from "electron"
import { release, totalmem } from "node:os"
import { createPerformanceSampler } from "./performance"
import { optimizeMemory } from "./memory-optimizer"
import { getDatabaseStorageBytes } from "./system-info"
import type { SystemInfo } from "@vessel/type"
import { readdir, realpath } from "fs/promises"
import { directoryNodes } from "./directory-nodes"
import { filterGitIgnoredEntries } from "./git-ignored-entries"
import { workspaceSessions } from "./workspace-sessions"
import { workspaceSession } from "./workspace-session-store"
import { basename, extname, isAbsolute, join, relative, resolve } from "path"

/**
 * 欢迎页主进程模块。
 *
 * 负责创建欢迎页使用的数据库连接，并集中注册以下 IPC：
 * - 选择并扫描工作区文件夹；
 * - 工作区打开与历史查询；
 * - 当前设备信息查询；
 * - 通用应用状态的增删改查；
 * - 数据库路径及当前会话信息查询。
 *
 * 模块的激活和销毁由 BaseModule 与 apps/index.ts 统一管理。
 */
export class WelcomeModule extends BaseModule {
  /** 当前模块持有的数据库实例，模块未激活或已销毁时为 null。 */
  private database: AppDatabase | null = null
  private stopSessionPrune: (() => void) | null = null
  private sessionPruneTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * 保存本模块成功注册的 IPC channel。
   * 销毁模块或初始化失败时，根据该列表统一移除 Handler。
   */
  private readonly registeredChannels: string[] = []

  /**
   * 激活欢迎页模块。
   *
   * BaseModule 会保证该方法不会被重复执行。
   * 数据库创建和 IPC 注册放在同一个 try 中，任一步失败都会清理已注册内容。
   */
  protected onActivate(): void {
    const database = new AppDatabase()

    try {
      /**
       * 打开系统文件夹选择窗口，并扫描文件夹内受支持的文件。
       *
       * preload 中的 dialog:openDirectory 会调用这里；
       * 此处只负责选择和扫描，不负责写入数据库。
       */
      /** Folder chooser that neither scans files nor touches the database, for callers that only need a path. */
      this.registerHandler("dialog:pickDirectory", async (event) => {
        const parentWindow = BrowserWindow.fromWebContents(event.sender)
        const options: Electron.OpenDialogOptions = { title: "选择项目文件夹", buttonLabel: "选择文件夹", properties: ["openDirectory", "createDirectory"] }
        const result = parentWindow ? await dialog.showOpenDialog(parentWindow, options) : await dialog.showOpenDialog(options)
        if (result.canceled || result.filePaths.length === 0) return null
        return { name: basename(result.filePaths[0]), path: result.filePaths[0] }
      })

      this.registerHandler("dialog:openDirectory", async (event) => {
        const parentWindow = BrowserWindow.fromWebContents(event.sender)

        const options: Electron.OpenDialogOptions = {
          title: "选择工作区",
          buttonLabel: "选择文件夹",
          properties: ["openDirectory", "createDirectory"]
        }

        // 优先绑定当前 Electron 窗口，使目录选择弹窗成为主窗口的模态弹窗。
        const result = parentWindow ? await dialog.showOpenDialog(parentWindow, options) : await dialog.showOpenDialog(options)

        // 用户主动取消选择时返回 null，不继续扫描和写入数据库。
        if (result.canceled || result.filePaths.length === 0) {
          return null
        }

        const workspacePath = result.filePaths[0]
        const files = await this.scanWorkspaceFiles(workspacePath)

        const workspace: WorkspaceDataInput = {
          name: basename(workspacePath),
          path: workspacePath,
          files
        }

        return workspace
      })

      /**
       * 记录一次工作区打开操作。
       * preload 会先调用目录选择 IPC，获得工作区数据后再调用这里完成持久化。
       */
      this.registerHandler("workspace:recordOpened", (_event, workspace: unknown) => {
        if (!isWorkspaceData(workspace)) {
          throw new TypeError("工作区数据格式不正确")
        }

        return database.recordWorkspaceOpened(workspace)
      })

      this.registerHandler("workspace:scanActivity", (_event, root: string) => scanWorkspaceActivity(root))

      this.registerHandler("workspace:readDirectory", async (_event, root: string, directory: string, options?: { includeIgnored?: boolean; respectGitIgnore?: boolean; hideAttachmentFolders?: boolean; metadata?: boolean }) => {
        if (typeof root !== "string" || typeof directory !== "string") throw new TypeError("目录路径必须为字符串")
        const rootRealPath = realpath(root)
        const [rootPath, directoryPath] = await Promise.all([rootRealPath, directory === root ? rootRealPath : realpath(directory)])
        const childPath = relative(rootPath, directoryPath)
        if (childPath === ".." || childPath.startsWith("../") || childPath.startsWith("..\\") || isAbsolute(childPath)) throw new Error("目录不属于当前工作区")
        const entries = await readdir(directoryPath, { withFileTypes: true })
        const settings = generalSettings()
        const ignoredPatterns = parseIgnoredPatterns(settings.ignoredFiles)
        const hiddenFolders = new Set(
          options?.hideAttachmentFolders && settings.attachmentLibraryEnabled
            ? (settings.attachmentFolders ?? []).map((folder) => attachmentFolderOffset(rootPath, folder) ?? attachmentFolderOffset(resolve(root), folder))
            : []
        )
        const filtered = entries.filter((entry) => {
          if (entry.isDirectory() && hiddenFolders.has(join(childPath, entry.name))) return false
          return (entry.isDirectory() || entry.isFile() || entry.isSymbolicLink()) && (options?.includeIgnored === true || !isIgnoredEntry(entry.name, ignoredPatterns))
        })
        const visible = options?.respectGitIgnore === true ? await filterGitIgnoredEntries(directoryPath, filtered) : filtered
        return directoryNodes(directoryPath, visible, options?.metadata !== false, rootPath)
      })

      this.registerHandler("workspace-session:get", async (_event, key: string) => {
        assertStateKey(key)
        if (!/^(workspace|resources)-tabs:/.test(key)) throw new TypeError("工作区会话 key 无效")
        if (isRemoteDataActive()) return workspaceSession(await readDataState(key, () => database.getState(key)))
        return runDataOperation(["vessel.db"], async () => {
          const store = workspaceSessions()
          const cached = await store.get(key)
          if (cached) return cached
          // Read old tab records once for compatibility; future writes use the store.
          const legacy = workspaceSession(database.getState(key))
          if (legacy) await store.set(key, legacy)
          return legacy
        })
      })
      this.registerHandler("workspace-session:set", async (_event, key: string, value: unknown) => {
        assertStateKey(key)
        if (!/^(workspace|resources)-tabs:/.test(key)) throw new TypeError("工作区会话 key 无效")
        const session = workspaceSession(value)
        if (!session) throw new TypeError("工作区会话无效")
        if (isRemoteDataActive()) return writeDataState(key, session, () => database.setState(key, session))
        await runDataOperation(["vessel.db"], () => workspaceSessions().set(key, session))
      })

      /** 查询最近打开的工作区，默认返回 10 条。 */
      this.registerHandler("workspace:listRecent", (_event, limit?: number) => {
        return database.getRecentWorkspaces(typeof limit === "number" ? limit : 10)
      })

      /** 查询指定工作区的每次打开明细，默认返回 100 条。 */
      this.registerHandler("workspace:listOpenRecords", (_event, workspaceId: unknown, limit?: number) => {
        // workspaceId 对应 workspaces 表的自增主键，只接受正整数。
        if (typeof workspaceId !== "number" || !Number.isInteger(workspaceId) || workspaceId <= 0) {
          throw new TypeError("workspaceId 必须是正整数")
        }

        return database.getWorkspaceOpenRecords(workspaceId, typeof limit === "number" ? limit : 100)
      })

      /** 获取当前设备、系统以及应用版本信息。 */
      this.registerHandler("device:getCurrent", () => database.getCurrentDevice())

      /** 根据 key 读取一项通用 JSON 状态；不存在时返回 null。 */
      this.registerHandler("app-state:get", (_event, key: unknown) => {
        assertStateKey(key)
        return database.getState(key)
      })

      /** 新增或覆盖一项通用 JSON 状态。 */
      this.registerHandler("app-state:set", (_event, key: unknown, value: unknown) => {
        assertStateKey(key)
        database.setState(key, value)
      })

      /** 删除指定 key 的通用状态，并返回是否实际删除成功。 */
      this.registerHandler("app-state:delete", (_event, key: unknown) => {
        assertStateKey(key)
        return database.deleteState(key)
      })

      /** 获取数据库路径、数据库版本、设备 ID 和本次应用会话 ID。 */
      this.registerHandler("storage:getInfo", () => database.getInfo())
      const readMainMemory = createMainMemoryReader()
      const samplePerformance = createPerformanceSampler(() => app.getAppMetrics(), totalmem, Date.now, () => ({ ...collectPerformanceSources(), mainMemory: readMainMemory() }))
      this.registerHandler("performance:snapshot", () => samplePerformance())
      this.registerHandler("performance:optimizeMemory", () => optimizeMemory())
      this.registerHandler("system:info", async (event): Promise<SystemInfo> => {
        const window = BrowserWindow.fromWebContents(event.sender)
        const display = window ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay()
        return {
          platform: process.platform,
          arch: process.arch,
          osRelease: release(),
          locale: app.getLocale(),
          electronVersion: process.versions.electron,
          storageBytes: await getDatabaseStorageBytes(database.getInfo().databasePath),
          display: { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor), scaleFactor: display.scaleFactor }
        }
      })

      const storageBrowser = new StorageBrowser(app.getPath("userData"))
      this.registerHandler("storage:listTables", () => storageBrowser.listTables())
      this.registerHandler("storage:readTable", (_event, name: string, page: number = 1, keyword: string = "", pageSize: number = 50) => {
        return storageBrowser.readTable(name, page, keyword, pageSize)
      })

      // A remote domain has its own app_sessions table; trim it once shortly after login, off the startup critical path.
      this.stopSessionPrune = onDataDomainChanged(() => {
        if (this.sessionPruneTimer) clearTimeout(this.sessionPruneTimer)
        if (!isRemoteDataActive()) return
        this.sessionPruneTimer = setTimeout(() => {
          void runDataOperation(["vessel.db"], () => database.pruneOldSessions(), { readTables: { "vessel.db": ["app_sessions", "workspace_open_records"] } }).catch(() => {})
        }, 30_000)
        this.sessionPruneTimer.unref?.()
      })

      // 所有初始化步骤成功后再保存实例，表示模块已经准备完毕。
      this.database = database
    } catch (error) {
      // 初始化中途失败时，回滚已经注册的 IPC，避免留下部分可用的模块状态。
      this.removeHandlers()
      database.close()
      throw error
    }
  }

  /**
   * 递归扫描工作区中的受支持文件。
   *
   * 只进入普通文件夹，不跟随符号链接，避免循环目录导致无限递归。
   */
  private async scanWorkspaceFiles(directoryPath: string, ignoredPatterns?: string[]): Promise<WorkspaceFile[]> {
    const patterns = ignoredPatterns ?? parseIgnoredPatterns(generalSettings().ignoredFiles)
    const files: WorkspaceFile[] = []
    const entries = await readdir(directoryPath, {
      withFileTypes: true
    })

    for (const entry of entries) {
      if (isIgnoredEntry(entry.name, patterns)) {
        continue
      }
      const entryPath = join(directoryPath, entry.name)

      if (entry.isDirectory()) {
        const children = await this.scanWorkspaceFiles(entryPath, patterns)
        files.push(...children)
        continue
      }

      if (!entry.isFile()) {
        continue
      }

      const extension = extname(entry.name).toLowerCase()

      if (!SUPPORTED_EXTENSIONS.has(extension)) {
        continue
      }

      files.push({
        name: entry.name,
        path: entryPath
      })
    }

    return files
  }

  /**
   * 销毁欢迎页模块。
   * 先注销 IPC，阻止新的数据库调用，再关闭当前数据库连接。
   */
  protected onDispose(): void {
    this.stopSessionPrune?.()
    this.stopSessionPrune = null
    if (this.sessionPruneTimer) clearTimeout(this.sessionPruneTimer)
    this.removeHandlers()
    this.database?.close()
    this.database = null
  }

  /**
   * 注册 IPC Handler，并记录 channel。
   * 所有 Handler 必须通过该方法注册，才能在销毁时被完整清理。
   */
  private registerHandler(channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void {
    const usesDatabase = /^(app-state:|workspace-session:|storage:|device:getCurrent$|system:info$|workspace:(recordOpened|listRecent|listOpenRecords)$)/.test(channel)
    ipcMain.handle(channel, (event, ...args) => {
      if (!usesDatabase) return listener(event, ...args)
      assertDataClient(event?.sender?.id)
      if (channel.startsWith("workspace-session:")) return listener(event, ...args)
      if (channel === 'app-state:set') {
        const [key, value] = args
        assertStateKey(key)
        const clean = slimLastWorkspace(key, value)
        return writeDataState(key, clean, () => listener(event, key, clean))
      }
      if (channel === 'app-state:get') {
        const [key] = args
        assertStateKey(key)
        return Promise.resolve(readDataState(key, () => listener(event, ...args))).then((value) => {
          const slim = slimLastWorkspace(key, value)
          // Older versions stored the whole scanned file list here (over 1 MB); rewrite it once so every later read stays small.
          if (slim !== value) void writeDataState(key, slim, () => this.database?.setState(key as string, slim)).catch(() => {})
          return slim
        })
      }
      const readTables = ({
        'workspace:listRecent': ['workspaces'], 'workspace:listOpenRecords': ['workspace_open_records'],
        'device:getCurrent': ['devices']
      } as Record<string, string[]>)[channel]
      return runDataOperation(channel.startsWith("storage:") ? [...STORAGE_DATABASES] : ["vessel.db"], () => listener(event, ...args), readTables && isRemoteDataActive() ? { readTables: { 'vessel.db': readTables } } : undefined)
    })
    this.registeredChannels.push(channel)
  }

  /**
   * 逆序移除本模块注册的全部 IPC Handler。
   * splice(0) 会同时清空原数组，保证重复清理不会再次操作旧 channel。
   */
  private removeHandlers(): void {
    for (const channel of this.registeredChannels.splice(0).reverse()) {
      ipcMain.removeHandler(channel)
    }
  }
}
