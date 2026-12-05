import { expect, it, vi } from 'vitest'
import { browserDevtoolsViewport, browserPopupOverlapsPane, popupOverlapsPane, watchBrowserPopupOverlap } from '@/pages/browser/popup-overlap'
const pane={left:960,right:1400,top:160,bottom:900,width:440,height:740}
it('reserves the bottom transit panel and resize grip while leaving the exposed console live', () => {
 const sheet = document.createElement('div')
 sheet.dataset.transitContainer = ''; sheet.setAttribute('role', 'dialog'); sheet.dataset.state = 'open'
 const surface = document.createElement('div'); surface.dataset.transitSurface = 'bottom'; surface.className = 'transit-sheet'
 surface.getBoundingClientRect = () => ({left:0,right:1400,top:650,bottom:900,width:1400,height:250} as DOMRect)
 const grip = document.createElement('div'); grip.setAttribute('role','separator')
 grip.getBoundingClientRect = () => ({left:0,right:1400,top:645,bottom:655,width:1400,height:10} as DOMRect)
 surface.append(grip); sheet.append(surface); document.body.append(sheet)
 try {
  const viewport = browserDevtoolsViewport(pane)
  expect(viewport).toEqual({...pane,bottom:645,height:485})
  expect(browserPopupOverlapsPane(viewport)).toBe(false)
  surface.dataset.transitSurface = 'floating'
  expect(browserDevtoolsViewport(pane)).toEqual(pane)
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  sheet.hidden = true
  expect(browserDevtoolsViewport(pane)).toEqual(pane)
 } finally { sheet.remove() }
})
it('lets calendar outside clicks reach its dismiss layer over the native console', () => {
 const layer = document.createElement('div')
 layer.dataset.calendarDismissLayer = ''
 layer.getBoundingClientRect = () => ({left:0,right:1400,top:0,bottom:900,width:1400,height:900} as DOMRect)
 document.body.append(layer)
 try { expect(browserPopupOverlapsPane(pane)).toBe(true) } finally { layer.remove() }
 expect(browserPopupOverlapsPane(pane)).toBe(false)
})
it('ignores the browser docking frame while preserving occlusion from another floating activity', () => {
 const sheet = document.createElement('div')
 sheet.setAttribute('role', 'dialog'); sheet.dataset.state = 'open'; sheet.dataset.activityDock = 'browser'
 sheet.getBoundingClientRect = () => ({ ...pane } as DOMRect)
 document.body.append(sheet)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(false)
  sheet.dataset.activityDock = 'git'
  expect(browserPopupOverlapsPane(pane)).toBe(true)
 } finally { sheet.remove() }
})
it('keeps right-docked DevTools visible when the left activity menu opens',()=>{
 expect(popupOverlapsPane({left:52,right:280,top:300,bottom:480,width:228,height:180},pane)).toBe(false)
})
it('keeps the resource layer bookmarks above an overlapping native console', () => {
 const popup = document.createElement('div')
 popup.dataset.resourceLayerPopup = ''
 popup.getBoundingClientRect = () => ({ ...pane } as DOMRect)
 document.body.append(popup)
 try { expect(browserPopupOverlapsPane(pane)).toBe(true) } finally { popup.remove() }
 expect(browserPopupOverlapsPane(pane)).toBe(false)
})
it('keeps saved-file preview actions above the native console until the toast is dismissed',()=>{
 const toast=document.createElement('li')
 toast.setAttribute('data-sonner-toast','')
 toast.className='vessel-browser-save-toast'
 toast.dataset.visible='true'
 toast.getBoundingClientRect=()=>({left:1000,right:1380,top:800,bottom:880,width:380,height:80} as DOMRect)
 document.body.append(toast)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  toast.dataset.removed='true'
  expect(browserPopupOverlapsPane(pane)).toBe(false)
  delete toast.dataset.removed
  toast.dataset.visible='false'
  expect(browserPopupOverlapsPane(pane)).toBe(false)
 } finally { toast.remove() }
})
it('hides the native view for a portal that actually overlaps it',()=>{
 expect(popupOverlapsPane({left:900,right:1100,top:200,bottom:400,width:200,height:200},pane)).toBe(true)
 expect(popupOverlapsPane({left:960,right:960,top:200,bottom:200,width:0,height:0},pane)).toBe(false)
})

it('ignores transparent transit sheet space but detects the actual docked pane', () => {
 const sheet = document.createElement('div')
 sheet.setAttribute('role', 'dialog'); sheet.dataset.state = 'open'; sheet.dataset.transitContainer = ''
 sheet.getBoundingClientRect = () => ({ left:0,right:1400,top:0,bottom:900,width:1400,height:900 } as DOMRect)
 const surface = document.createElement('div'); surface.className = 'transit-sheet'
 surface.getBoundingClientRect = () => ({left:52,right:400,top:0,bottom:900,width:348,height:900} as DOMRect)
 sheet.append(surface); document.body.append(sheet)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(false)
  surface.getBoundingClientRect = () => ({left:1000,right:1400,top:0,bottom:900,width:400,height:900} as DOMRect)
  expect(browserPopupOverlapsPane(pane)).toBe(true)
 } finally { sheet.remove() }
})

it('keeps address suggestions above DevTools and restores the view when suggestions close', () => {
 const suggestions = document.createElement('div')
 suggestions.className = 'history-completion'
 suggestions.getBoundingClientRect = () => ({left:160,right:1200,top:100,bottom:360,width:1040,height:260} as DOMRect)
 document.body.append(suggestions)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  suggestions.getBoundingClientRect = () => ({left:160,right:900,top:100,bottom:360,width:740,height:260} as DOMRect)
  expect(browserPopupOverlapsPane(pane)).toBe(false)
  suggestions.getBoundingClientRect = () => ({left:160,right:1200,top:100,bottom:360,width:1040,height:260} as DOMRect)
  expect(browserPopupOverlapsPane(pane)).toBe(true)
 } finally { suggestions.remove() }
 expect(browserPopupOverlapsPane(pane)).toBe(false)
})


it('keeps the browser more menu above DevTools and restores the console when dismissed', () => {
 const menu = document.createElement('div')
 menu.className = 'vessel-browser-more-popup'
 menu.dataset.state = 'open'
 menu.getBoundingClientRect = () => ({left:1100,right:1380,top:100,bottom:600,width:280,height:500} as DOMRect)
 document.body.append(menu)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  menu.dataset.state = 'closed'
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  menu.remove()
  expect(browserPopupOverlapsPane(pane)).toBe(false)
 } finally { menu.remove() }
})

it('follows animated menu geometry without further DOM mutations and stops after disposal', async () => {
 const frames = new Map<number, FrameRequestCallback>()
 let id = 0
 vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id })
 vi.stubGlobal('cancelAnimationFrame', (value: number) => frames.delete(value))
 const tick = () => { const queued = [...frames.values()]; frames.clear(); queued.forEach(callback => callback(0)) }
 const menu = document.createElement('div')
 menu.className = 'vessel-browser-more-popup'; menu.dataset.state = 'open'
 let top = -600
 menu.getBoundingClientRect = () => ({left:1100,right:1380,top,bottom:top+500,width:280,height:500} as DOMRect)
 const changed = vi.fn()
 const stop = watchBrowserPopupOverlap(() => pane, changed)
 try {
  document.body.append(menu)
  await Promise.resolve(); tick()
  expect(changed).not.toHaveBeenCalled()
  top = 100 // Popper/animation moves it on a later paint without a mutation.
  tick()
  expect(changed).toHaveBeenLastCalledWith(true)
  menu.dataset.state = 'closed'; tick()
  expect(changed).toHaveBeenCalledTimes(1)
  menu.remove(); await Promise.resolve(); tick()
  expect(changed).toHaveBeenLastCalledWith(false)
  stop()
  expect(frames.size).toBe(0)
 } finally { stop(); menu.remove(); vi.unstubAllGlobals() }
})

it('keeps native DevTools behind a browser Sheet throughout its exit animation', () => {
 const sheet = document.createElement('div')
 sheet.setAttribute('role', 'dialog'); sheet.dataset.browserSheet = ''; sheet.dataset.state = 'open'
 sheet.getBoundingClientRect = () => ({left:1000,right:1400,top:0,bottom:900,width:400,height:900} as DOMRect)
 document.body.append(sheet)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  // Radix switches state before its Presence removes the animated surface.
  sheet.dataset.state = 'closed'
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  sheet.remove()
  expect(browserPopupOverlapsPane(pane)).toBe(false)
 } finally { sheet.remove() }
})

it('keeps native DevTools behind the calendar until its exit animation ends', () => {
 const calendar = document.createElement('div')
 calendar.className = 'vessel-date-popover'
 calendar.setAttribute('role', 'dialog')
 calendar.dataset.state = 'open'
 calendar.getBoundingClientRect = () => ({left:880,right:1200,top:40,bottom:400,width:320,height:360} as DOMRect)
 document.body.append(calendar)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  calendar.dataset.state = 'closed'
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  calendar.remove()
  expect(browserPopupOverlapsPane(pane)).toBe(false)
 } finally { calendar.remove() }
})

it('restores the console when an overlapping surface stops receiving input', () => {
 const popup = document.createElement('div')
 popup.className = 'browser-devtools-settings'
 popup.dataset.state = 'closed'
 popup.getBoundingClientRect = () => ({left:1000,right:1400,top:160,bottom:550,width:400,height:390} as DOMRect)
 document.body.append(popup)
 try {
  expect(browserPopupOverlapsPane(pane)).toBe(true)
  popup.style.pointerEvents = 'none'
  expect(browserPopupOverlapsPane(pane)).toBe(false)
  popup.style.pointerEvents = 'auto'
  popup.style.visibility = 'hidden'
  expect(browserPopupOverlapsPane(pane)).toBe(false)
 } finally { popup.remove() }
})

it('stops polling a stationary popup and ignores unrelated document mutations', async () => {
 let id = 0
 const frames = new Map<number, FrameRequestCallback>()
 vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id })
 vi.stubGlobal('cancelAnimationFrame', (value: number) => frames.delete(value))
 const tick = () => { const queued = [...frames.values()]; frames.clear(); queued.forEach(callback => callback(0)) }
 const popup = document.createElement('div')
 popup.className = 'vessel-browser-more-popup'; popup.dataset.state = 'open'
 popup.getBoundingClientRect = vi.fn(() => pane as DOMRect)
 document.body.append(popup)
 const unrelated = document.createElement('section')
 document.body.append(unrelated)
 const stop = watchBrowserPopupOverlap(() => pane, vi.fn())
 try {
  tick(); tick(); tick()
  expect(frames.size).toBe(0)
  const calls = vi.mocked(popup.getBoundingClientRect).mock.calls.length
  unrelated.append(document.createElement('span'))
  await Promise.resolve()
  expect(frames.size).toBe(0)
  expect(popup.getBoundingClientRect).toHaveBeenCalledTimes(calls)
  popup.dispatchEvent(new Event('transitionrun', { bubbles: true }))
  tick()
  expect(frames.size).toBe(1)
  popup.dispatchEvent(new Event('transitionend', { bubbles: true }))
  tick(); tick(); tick()
  expect(frames.size).toBe(0)
 } finally { stop(); popup.remove(); unrelated.remove(); vi.unstubAllGlobals() }
})
