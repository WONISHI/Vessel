import { createRequire } from 'node:module'
import type { WebContentsView } from 'electron'
type ESRuntime = { ready: Promise<void>; startCapture(image?: Buffer): Promise<void>; openSettings(): Promise<void>; createSettingsView(): Promise<WebContentsView>; togglePins(): void }
let runtime: ESRuntime | undefined
function getRuntime() {
  // Keep the upstream entry and native dependency resolution intact instead of
  // bundling a second copy into Vessel's main entry. This creates no child app.
  return runtime ??= createRequire(__filename)('@vessel/esearch-full') as ESRuntime
}
export async function startFullESearchCapture(image?: Buffer) { await getRuntime().startCapture(image) }
export async function openFullESearchSettings() { await getRuntime().openSettings() }
export async function createFullESearchSettingsView() { return getRuntime().createSettingsView() }
export function toggleFullESearchPins() { runtime?.togglePins() }
