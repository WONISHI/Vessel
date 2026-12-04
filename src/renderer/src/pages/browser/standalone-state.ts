import type { StandaloneBrowserState } from "../../../../shared/browser-standalone"

let state: StandaloneBrowserState | undefined
export const getStandaloneBrowserState = () => state
export function setStandaloneBrowserState(value: StandaloneBrowserState | undefined) { state = value }
