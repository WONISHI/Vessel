import { createContext } from "react"

export const WorkspaceFullscreen = createContext(false)
export type WorkspaceFullscreenControl = (fullscreen: boolean, change: (fullscreen: boolean) => void) => void
