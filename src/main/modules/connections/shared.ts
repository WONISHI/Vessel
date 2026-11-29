import { app } from "electron"
import { join } from "node:path"
import { SshService } from "./ssh-service"
import { ConnectionStore } from "./store"

let store: ConnectionStore | undefined
let ssh: SshService | undefined

/** One store per process so the SSH tools and the system domain never overwrite each other's file writes. */
export const connectionStore = () => (store ??= new ConnectionStore(join(app.getPath("userData"), "connections.json")))
export const sshService = () => (ssh ??= new SshService(connectionStore()))
