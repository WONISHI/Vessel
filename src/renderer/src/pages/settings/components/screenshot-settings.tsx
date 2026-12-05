import { WorkspaceVisible } from '@/components/workspace/components/layout-main/document-cache'
import { Button } from '@/components/ui/button'
import { useContext, useLayoutEffect, useRef, useState } from 'react'

/** Reserve one native surface for the original settings, including OCR and recording. */
export function ScreenshotSettings() {
  const visible = useContext(WorkspaceVisible)
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    if (!visible || !host.current) return
    let active = true
    let frame = 0
    let previous = ''
    const sync = () => {
      frame = 0
      if (!active || !host.current) return
      const { x, y, width, height } = host.current.getBoundingClientRect()
      const key = `${x},${y},${width},${height}`
      if (key === previous) return
      previous = key
      void window.electronAPI.openScreenshotSettings({ x, y, width, height }).then(() => {
        if (active) setReady(true)
      }).catch(reason => {
        if (active) setError(String(reason).replace(/^Error: Error invoking remote method '[^']+': (?:Error: )?/, ''))
      })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    const observer = new ResizeObserver(schedule)
    observer.observe(host.current)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    sync()
    return () => {
      active = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      void window.electronAPI.openScreenshotSettings(null).catch(console.error)
    }
  }, [visible, attempt])
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/20" aria-label="截图设置">
    <div className="shrink-0 border-b px-6 py-4">
      <h2>截图设置</h2>
      <p className="mt-1 text-xs text-muted-foreground">截图、图片编辑、OCR 与录屏等配置，修改后自动保存。</p>
    </div>
    <div ref={host} className="min-h-0 flex-1" data-screenshot-settings-host>
      {error ? <div role="alert" className="m-6 space-y-3 text-sm">
        <p className="text-destructive">截图设置加载失败：{error}</p>
        <Button variant="outline" onClick={() => { setError(''); setReady(false); setAttempt(value => value + 1) }}>重新加载</Button>
      </div> : !ready && <p role="status" className="p-6 text-sm text-muted-foreground">正在加载截图设置…</p>}
    </div>
  </section>
}
