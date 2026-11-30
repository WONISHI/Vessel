import './esearch-host.css'
import { recognizeImage } from '@/lib/image/image-ocr'

export interface CaptureData {
  mode: 'capture' | 'pin'; image: string; platform?: string; canScroll?: boolean;
  display?: { id: number; bounds: { x: number; y: number; width: number; height: number }; size: { width: number; height: number }; scaleFactor: number }
}
export interface ScreenshotAPI {
  data(): Promise<CaptureData>; ready(): Promise<void>; close(): Promise<void>;
  copyText(text: string): Promise<void>; translate(text: string, target: string): Promise<string>;
  setTextEditing(editing: boolean): Promise<void>; writeImage(image: string): Promise<void>;
  saveImage(bytes: Uint8Array, format: string): Promise<boolean>; capture(): Promise<string>;
  ignoreMouse(ignore: boolean): Promise<void>; cursor(): Promise<{ x: number; y: number }>;
  finish(image: string, pin: boolean): Promise<void>;
  copy(): Promise<void>; pinMenu(): Promise<void>;
  pinStyle(style: { opacity?: number; shadow?: boolean }): Promise<void>;
  onPinStyleToggle(callback: () => void): () => void;
  pinDrag(value: { phase: 'start' | 'move' | 'end'; x: number; y: number }): Promise<void>;
}
declare global { interface Window { screenshotAPI: ScreenshotAPI; __vesselESearchData: CaptureData } }

function showError(message: string) {
  const note = document.createElement('div')
  note.className = 'vessel-capture-notice'
  note.setAttribute('role', 'alert')
  note.textContent = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
  document.body.append(note)
  setTimeout(() => note.remove(), 4500)
}
let recognizing = false
async function recognize(image: string, translate: boolean) {
  if (recognizing) return
  recognizing = true
  const modal = document.createElement('dialog')
  modal.className = 'vessel-capture-dialog'
  const heading = document.createElement('h2'); heading.textContent = translate ? '截图翻译' : '截图文字识别'
  const status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = '正在本地识别…'
  const field = document.createElement('textarea'); field.setAttribute('aria-label', translate ? '截图翻译结果' : '截图识别结果'); field.readOnly = true
  const controls = document.createElement('div')
  const copy = document.createElement('button'); copy.textContent = '复制文字'; copy.disabled = true
  const close = document.createElement('button'); close.textContent = '返回截图'
  const dismiss = () => { modal.close(); modal.remove(); recognizing = false }
  close.onclick = dismiss
  modal.addEventListener('cancel', event => { event.preventDefault(); dismiss() })
  copy.onclick = () => { void window.screenshotAPI.copyText(field.value).then(() => { copy.textContent = '已复制'; setTimeout(() => { copy.textContent = '复制文字' }, 1200) }).catch(error => showError(String(error))) }
  controls.append(close, copy); modal.append(heading, status, field, controls); document.body.append(modal); modal.showModal()
  try {
    const text = await recognizeImage(image)
    if (!modal.isConnected) return
    field.value = text
    if (translate && text.trim()) {
      status.textContent = '正在翻译为简体中文…'
      field.value = await window.screenshotAPI.translate(text, 'zh-CN')
    }
    status.textContent = text.trim() ? '识别完成' : '未识别到文字，请尝试扩大选区'
    copy.disabled = !field.value.trim()
  } catch (error) { status.textContent = error instanceof Error ? error.message : String(error) }
}

export async function startESearchCapture(data: CaptureData) {
  if (!data.display) throw new Error('缺少截图屏幕信息，请重启 Vessel')
  window.__vesselESearchData = data
  for (const name of ['root.css', 'clip.css']) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL(`./vendor/esearch/${name}`, document.baseURI).href; document.head.append(link)
    await new Promise<void>((resolve, reject) => { link.onload = () => resolve(); link.onerror = () => reject(new Error('截图样式加载失败')) })
  }
  document.body.classList.add('window_bg')
  document.getElementById('root')?.remove()
  window.addEventListener('unhandledrejection', event => showError(String(event.reason)))
  window.addEventListener('vessel-esearch-error', event => showError((event as CustomEvent<string>).detail))
  window.addEventListener('vessel-esearch-recognize', event => { const data = (event as CustomEvent<{ image: string; translate: boolean }>).detail; void recognize(data.image, data.translate) })
  document.addEventListener('focusin', event => { if ((event.target as HTMLElement).matches('textarea,input')) void window.screenshotAPI.setTextEditing(true) })
  document.addEventListener('focusout', () => void window.screenshotAPI.setTextEditing(false))
  document.addEventListener('keydown', event => {
    if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !(event.target as HTMLElement).matches('input,textarea,[contenteditable="true"]') && !document.querySelector('.vessel-capture-dialog[open]')) {
      event.preventDefault()
      document.getElementById('tool_copy')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
    }
  })
  const source = new URL('./vendor/esearch/capture.js', document.baseURI).href
  await import(/* @vite-ignore */ source)
}
