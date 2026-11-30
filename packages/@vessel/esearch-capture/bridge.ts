const handlers = new Map<string, (args: any[]) => unknown>()
const api = () => window.screenshotAPI
let pending: Promise<unknown> = Promise.resolve()
let pointer = { x: 0, y: 0 }
let pointerTimer: ReturnType<typeof setInterval> | undefined
const report = (error: unknown) => window.dispatchEvent(new CustomEvent('vessel-esearch-error', { detail: String(error) }))
export function renderOn(name: string, callback: (args: any[]) => unknown) { handlers.set(name, callback) }
export function renderSend(name: string, args: any[]) {
 if (name === 'clip_show') void api().ready()
 else if (name === 'clip_close') {
  clearInterval(pointerTimer)
  void pending.then(() => api().close()).catch(report)
 } else if (name === 'clip_ding') {
  pending = api().finish(args[0], true).catch(error => { report(error); throw error })
 } else if (name === 'vessel_ocr' || name === 'vessel_translate') {
  window.dispatchEvent(new CustomEvent('vessel-esearch-recognize', { detail: { image: args[0], translate: name === 'vessel_translate' } }))
 } else if (name === 'windowIgnoreMouse') {
  void api().ignoreMouse(Boolean(args[0])).catch(report)
  if (args[0] && !pointerTimer) pointerTimer = setInterval(() => { void api().cursor().then(value => { pointer = value }).catch(report) }, 100)
  if (!args[0]) { clearInterval(pointerTimer); pointerTimer = undefined }
 }
}
export function renderSendSync(name: string, _args: unknown[]) {
 if (name === 'getMousePos') return { po: pointer, ab: pointer }
 throw new Error(`Unsupported eSearch synchronous operation: ${name}`)
}
export async function startCapture(data: any) {
 await handlers.get('clip_init')?.([[data.display], data.image, data.display.id, 'no', 0])
}
