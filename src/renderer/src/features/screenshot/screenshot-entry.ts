import { startESearchCapture } from './esearch-host'

// Pins retain Vessel's native window controls; new selections use eSearch.
void window.screenshotAPI.data().then(async data => {
  if (data.mode === 'pin') (await import('./pin-entry')).showPinnedCapture(data.image)
  else await startESearchCapture(data)
}).catch(async error => {
  console.error('Screenshot initialization failed', error)
  document.body.textContent = `截图编辑器加载失败：${error instanceof Error ? error.message : String(error)}。按 Esc 关闭。`
  document.body.style.cssText = 'margin:0;padding:32px;background:#fff;color:#222;font:14px system-ui'
  document.addEventListener('keydown', event => { if (event.key === 'Escape') void window.screenshotAPI.close() })
  await window.screenshotAPI.ready()
})
