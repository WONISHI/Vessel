import defaults from './defaults.cjs'
const values = structuredClone(defaults)
values.工具栏.按钮大小 = 36
values.工具栏.按钮图标比例 = 0.65
values.工具栏.功能 = ['close', 'ocr', 'ding', 'long', 'translate', 'copy', 'save']
values.图像编辑.编辑栏.功能 = ['draw.free', 'shape.rect', 'shape.circle', 'shape.text', 'shape.number', 'shape.arrow', 'filter.pixelate', 'filter.blur']
values.框选.自动框选.图像识别 = true
values.框选.识别窗口 = false
values.广截屏.模式 = '手动'
values.广截屏.显示模式 = '覆盖'
values.工具快捷键.ocr = ''
values.工具快捷键.copy = 'enter'
values.工具快捷键.save = 'ctrl+s,command+s'
values.工具快捷键.close = 'esc'
values.工具快捷键.ding = 'ctrl+p,command+p'
values.工具快捷键.long = 'ctrl+l,command+l'
if (!globalThis.__vesselESearchData?.canScroll) values.工具栏.功能 = values.工具栏.功能.filter(tool => tool !== 'long')
values.字体.主要字体 = 'system-ui, -apple-system, sans-serif'
values.字体.等宽字体 = 'ui-monospace, monospace'
values.OCR.类型 = 'vessel'
const storageKey = 'vessel-esearch-capture-settings-v1'
const remembered = ['图像编辑', '框选.记忆', '保存.默认格式']
const get = (path: string) => path.split('.').reduce((value, key) => value?.[key], values)
const assign = (path: string, value: unknown) => {
 const keys = path.split('.')
 if (keys.some(key => ['__proto__', 'prototype', 'constructor'].includes(key))) return
 const last = keys.pop()!
 const target = keys.reduce((obj, key) => obj[key] ??= {}, values)
 target[last] = value
}
try {
 const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
 // Keep the new toolbar and capabilities defined by the host, not stale settings.
 for (const key of ['框选.记忆', '保存.默认格式']) if (saved[key] !== undefined) assign(key, saved[key])
} catch { /* A damaged preference must not prevent taking a screenshot. */ }
export default {
 get,
 set(path: string, value: unknown) {
  assign(path, value)
  try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(remembered.map(key => [key, get(key)])))) } catch { /* Preferences are optional. */ }
 },
 getAll: () => values,
}
