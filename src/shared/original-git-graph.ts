import type { GitGraphViewInitialState, GitGraphViewGlobalState, GitGraphViewWorkspaceState, RequestMessage, ResponseMessage } from "../../packages/@vessel/git-graph/upstream/src/types"

export type OriginalGraphRequest = RequestMessage | { command: "saveExtensionSettings"; settings: Record<string, unknown> }
export interface OriginalGraphAction { kind: string; [key: string]: any }
export interface OriginalGraphResult { messages: ResponseMessage[]; actions: OriginalGraphAction[] }
export interface OriginalGraphBootstrap {
  initialState: GitGraphViewInitialState
  globalState: GitGraphViewGlobalState
  workspaceState: GitGraphViewWorkspaceState
  settings: Record<string, unknown>
}
export interface OriginalGraphAPI {
  bootstrap(root: string): Promise<OriginalGraphBootstrap>
  request(root: string, message: OriginalGraphRequest): Promise<OriginalGraphResult>
}
