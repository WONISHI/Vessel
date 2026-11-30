import { installPinImageInteractions } from './pin-image-interactions'
import './pin-entry.css'

export function showPinnedCapture(image: string) {
  const api = window.screenshotAPI
  const root = document.getElementById('root')!
  document.body.classList.add('shot-pin-window')
  const fail = (error: unknown) => { console.error('Pinned image failed', error) }
  const more = document.createElement('button')
  more.className = 'pin-more'; more.type = 'button'; more.textContent = '···'; more.setAttribute('aria-label', '贴图菜单')
  more.onclick = () => void api.pinMenu().catch(fail)
  const styleBar = document.createElement('div'); styleBar.className = 'pin-style-bar'; styleBar.hidden = true
  const label = document.createElement('label'); label.textContent = '不透明度'
  const opacity = document.createElement('input'); opacity.type = 'range'; opacity.min = '20'; opacity.max = '100'; opacity.value = '100'; opacity.setAttribute('aria-label', '贴图不透明度')
  opacity.oninput = () => void api.pinStyle({ opacity: Number(opacity.value) / 100 }).catch(fail)
  label.append(opacity); styleBar.append(label)
  api.onPinStyleToggle(() => { styleBar.hidden = !styleBar.hidden })
  const img = document.createElement('img'); img.src = image; img.className = 'pin-image'; img.draggable = false
  installPinImageInteractions(img, api, fail)
  root.append(img, more, styleBar)
  window.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Escape') void api.close()
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') { event.preventDefault(); void api.copy().catch(fail) }
  })
}
