import { NetworkTestModule } from "@main/modules/network-test.module"
import { ApiClientModule } from "@main/modules/api-client/index.module"
import { type BaseModule, type ModuleConstructor } from "@main/modules/base/index"
import { ConnectionsModule } from "@main/modules/connections/index.module"
import { ExtensionBridgeModule } from "@main/modules/extension-bridge/index.module"
import { FilesModule } from "@main/modules/files/index.module"
import { GitModule } from "@main/modules/git/index.module"
import { TodosModule } from "@main/modules/todos/index.module"
import { WelcomeModule } from "@main/modules/welcome/index.module"

const MODULES: ModuleConstructor[] = [NetworkTestModule, WelcomeModule, FilesModule, TodosModule, GitModule, ApiClientModule, ConnectionsModule, ExtensionBridgeModule]

class MainApps {
  private modules: BaseModule[] = []

  /** Performs the activate operation. */
  activate(): void {
    if (this.modules.length > 0) return

    const modules = MODULES.map((Module) => new Module())
    const activatedModules: BaseModule[] = []

    try {
      for (const module of modules) {
        module.activate()
        activatedModules.push(module)
      }

      this.modules = modules
    } catch (error) {
      for (const module of activatedModules.reverse()) {
        module.dispose()
      }

      throw error
    }
  }

  /** Disposes dispose. */
  dispose(): void {
    for (const module of this.modules.splice(0).reverse()) {
      module.dispose()
    }
  }
}

export const mainApps = new MainApps()
