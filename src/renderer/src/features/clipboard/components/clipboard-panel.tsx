import type { ClipboardDetail, ClipboardEntry, ClipboardHistoryAPI, ClipboardKind, ClipboardState } from '@vessel/type'
import { Check, Clipboard, Ellipsis, Folder, Pause, Pin, Play, Plus, Search, Star, Trash2, Type, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ClipboardCard } from '../ecopaste/clipboard-card'
import { kindLabels } from '../ecopaste/kinds'

declare global { interface Window { clipboardAPI: ClipboardHistoryAPI } }

/** EcoPaste presentation adapted to Vessel's isolated Electron clipboard bridge. */
export function ClipboardPanel() {
  const api = window.clipboardAPI
  const mac = navigator.platform.includes('Mac')
  const [state, setState] = useState<ClipboardState>()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<ClipboardKind>()
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [groupId, setGroupId] = useState<number>()
  const [selected, setSelected] = useState<number>()
  const [revision, setRevision] = useState(0)
  const [menu, setMenu] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [inspecting, setInspecting] = useState<ClipboardEntry>()
  const [detail, setDetail] = useState<ClipboardDetail>()
  const [note, setNote] = useState('')
  const [noteGroup, setNoteGroup] = useState('')
  const [newGroup, setNewGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const historyViewport = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const entries = state?.entries || []
  const active = entries.find(entry => entry.id === selected) || entries[0]
  const groups = state?.groups || []

  useEffect(() => {
    if (!api) return
    const stop = api.onChange(() => setRevision(value => value + 1))
    const show = api.onShow(() => {
      setQuery(''); setKind(undefined); setPinnedOnly(false); setFavoriteOnly(false); setGroupId(undefined); setSelected(undefined)
      setMenu(false); setMessage(''); setInspecting(undefined); setNewGroup(false)
      if (historyViewport.current) historyViewport.current.scrollTop = 0
      setRevision(value => value + 1)
      requestAnimationFrame(() => { searchRef.current?.focus(); searchRef.current?.select() })
    })
    searchRef.current?.focus()
    return () => { stop(); show() }
  }, [api])
  useEffect(() => {
    if (!api) return
    let disposed = false
    const timer = setTimeout(() => {
      void api.state({ query, kind, pinnedOnly, ...(favoriteOnly ? { favoriteOnly } : {}), ...(groupId === undefined ? {} : { groupId }) })
        .then(value => { if (!disposed) setState(value) })
        .catch(error => { if (!disposed) setMessage(String(error)) })
    }, query ? 120 : 0)
    return () => { disposed = true; clearTimeout(timer) }
  }, [api, query, kind, pinnedOnly, favoriteOnly, groupId, revision])
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  useEffect(() => {
    if (!inspecting) return
    let disposed = false
    void api.detail(inspecting.id).then(value => { if (!disposed) setDetail(value) }).catch(error => { if (!disposed) setMessage(String(error)) })
    return () => { disposed = true }
  }, [api, inspecting])
  // Keep keyboard focus inside dialogs; returning focus also preserves search shortcuts.
  useEffect(() => {
    if (!inspecting && !newGroup) return
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    dialog?.querySelector<HTMLElement>('button,input,textarea')?.focus()
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const items = [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select') || [])]
      const next = items[(items.indexOf(document.activeElement as HTMLElement) + (event.shiftKey ? -1 : 1) + items.length) % items.length]
      if (next) { event.preventDefault(); next.focus() }
    }
    window.addEventListener('keydown', trap)
    return () => { window.removeEventListener('keydown', trap); searchRef.current?.focus() }
  }, [inspecting, newGroup])

  const run = async (action: () => Promise<unknown>, success = '') => {
    if (busyRef.current) return false
    busyRef.current = true; setBusy(true)
    try { await action(); setMessage(success); return true }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)); return false }
    finally { busyRef.current = false; setBusy(false) }
  }
  const inspect = (entry: ClipboardEntry) => {
    setMessage(''); setDetail(undefined); setNote(entry.note || ''); setNoteGroup(entry.groupId?.toString() || ''); setInspecting(entry)
  }
  const copy = (entry?: ClipboardEntry, plainText = false) => { if (entry) void run(() => api.copy(entry.id, plainText), '已复制') }
  const paste = (entry?: ClipboardEntry, plainText = false) => { if (entry) void run(() => api.paste(entry.id, plainText), '已粘贴到原来的输入位置') }
  const chooseRange = (range: 'all' | 'favorite' | 'pin' | number) => {
    setFavoriteOnly(range === 'favorite'); setPinnedOnly(range === 'pin'); setGroupId(typeof range === 'number' ? range : undefined); setSelected(undefined)
  }
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (inspecting) setInspecting(undefined)
        else if (newGroup) setNewGroup(false)
        else if (menu) setMenu(false)
        else void api?.close()
        return
      }
      if (inspecting || newGroup || menu) return
      const input = event.target instanceof HTMLElement && !!event.target.closest('input,textarea,select,[contenteditable=true]')
      const mod = mac ? event.metaKey : event.ctrlKey
      if (mod && event.key.toLowerCase() === 'f') { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return }
      if (mod && /^[1-9]$/.test(event.key)) { event.preventDefault(); paste(entries[Number(event.key) - 1]); return }
      if (mod && event.key.toLowerCase() === 'c' && !input && window.getSelection()?.isCollapsed !== false) { event.preventDefault(); copy(active, event.shiftKey); return }
      if (event.key === ' ' && !input && active) { event.preventDefault(); inspect(active); return }
      if (['ArrowDown', 'ArrowUp'].includes(event.key) || (!input || !query) && ['ArrowRight', 'ArrowLeft'].includes(event.key)) {
        event.preventDefault()
        const index = entries.findIndex(entry => entry.id === active?.id)
        const next = entries[Math.max(0, Math.min(entries.length - 1, index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1)))]
        if (next) setSelected(next.id)
      }
      if (event.key === 'Enter' && (input || event.target === document.body)) { event.preventDefault(); paste(active, event.shiftKey) }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  if (!api) return <div className="clipboard-boot">请在 Vessel 中使用 Control+V 打开剪贴板。</div>
  return <main className="clipboard-shell" aria-label="Vessel 剪贴板历史" aria-busy={busy}>
    <header className="eco-header">
      <span className="eco-brand"><Clipboard size={18} /><strong>剪贴板</strong><small>EcoPaste</small></span>
      <div className="eco-window-tools">
        <button aria-label="保持面板展开" title="保持面板展开" aria-pressed={!!state?.keepOpen} onClick={() => void run(() => api.keepOpen(!state?.keepOpen))}><Pin size={16} /></button>
        <div ref={menuRef} className="eco-menu-anchor">
          <button aria-label="更多操作" title="更多操作" aria-expanded={menu} onClick={() => { setMenu(value => !value); setConfirmClear(false) }}><Ellipsis size={19} /></button>
          {menu && <div className="eco-menu" role="menu">
            <button role="menuitem" onClick={() => { void run(() => api.pause(!state?.paused)); setMenu(false) }}>{state?.paused ? <Play size={15} /> : <Pause size={15} />}{state?.paused ? '继续记录复制内容' : '暂停记录复制内容'}</button>
            <button role="menuitem" disabled={!active || active.kind === 'image'} onClick={() => { copy(active, true); setMenu(false) }}><Type size={15} />复制选中项为纯文本</button>
            <button role="menuitem" className="eco-danger" onClick={() => { if (!confirmClear) { setConfirmClear(true); return } void run(() => api.clear()); setMenu(false) }}>{confirmClear ? <Check size={15} /> : <Trash2 size={15} />}{confirmClear ? '确认清空（保留固定和收藏）' : '清空普通历史'}</button>
            {groupId !== undefined && <button role="menuitem" className="eco-danger" onClick={() => { void run(async () => { await api.removeGroup(groupId); chooseRange('all') }); setMenu(false) }}><Folder size={15} />删除当前分组（保留记录）</button>}
          </div>}
        </div>
        <button aria-label="关闭剪贴板" title="关闭 · Esc" onClick={() => void api.close()}><X size={18} /></button>
      </div>
    </header>
    <label className="eco-search"><Search size={18} /><input ref={searchRef} type="search" aria-label="搜索剪贴板" placeholder="搜索内容、文件或备注…" value={query} onChange={event => { setQuery(event.target.value); setSelected(undefined) }} /><kbd>{mac ? '⌘ F' : 'Ctrl F'}</kbd></label>
    <nav className="eco-ranges" aria-label="记录分组">
      <button aria-pressed={!favoriteOnly && !pinnedOnly && groupId === undefined} onClick={() => chooseRange('all')}><Clipboard size={14} />全部</button>
      <button aria-pressed={favoriteOnly} onClick={() => chooseRange('favorite')}><Star size={14} />收藏</button>
      <button aria-pressed={pinnedOnly} onClick={() => chooseRange('pin')}><Pin size={14} />固定</button>
      {groups.map(group => <button key={group.id} aria-pressed={groupId === group.id} onClick={() => chooseRange(group.id)}><Folder size={14} />{group.name}</button>)}
      <button aria-label="新增分组" title="新增分组" onClick={() => { setMessage(''); setGroupName(''); setNewGroup(true) }}><Plus size={16} /></button>
    </nav>
    <nav className="eco-types" aria-label="内容类型"><button aria-pressed={!kind} onClick={() => setKind(undefined)}>所有类型</button>{(Object.entries(kindLabels) as [ClipboardKind, string][]).map(([value, label]) => <button key={value} aria-pressed={kind === value} onClick={() => { setKind(kind === value ? undefined : value); setSelected(undefined) }}>{label}</button>)}</nav>
    <ScrollArea viewportRef={historyViewport} className="eco-scroll-area" type="hover" scrollHideDelay={500}><section className="eco-list" role="listbox" aria-label="复制历史">{entries.map((entry, index) => <ClipboardCard key={entry.id} entry={entry} active={entry.id === active?.id} index={index} keyword={query} group={groups.find(group => group.id === entry.groupId)?.name} select={() => setSelected(entry.id)} paste={() => paste(entry)} copy={() => copy(entry)} pin={() => void run(() => api.pin(entry.id))} favorite={() => void run(() => api.favorite(entry.id))} inspect={() => inspect(entry)} remove={() => void run(() => api.remove(entry.id))} />)}
      {!entries.length && <div className="eco-empty"><Clipboard size={36} strokeWidth={1.25} /><strong>{!state ? '正在读取剪贴板' : query || kind || pinnedOnly || favoriteOnly || groupId !== undefined ? '没有找到匹配的记录' : '复制一点内容，留在这里'}</strong><span>{state?.paused ? '记录已暂停，可在右上角继续记录' : '在任意应用中复制文本、图片或文件'}</span></div>}
    </section></ScrollArea>
    <footer className="eco-footer"><span role="status">{message || (state?.paused ? '记录已暂停' : `${entries.length} / ${state?.total || 0} 条 · 仅保存在本机`)}</span><span>↑↓ 选择 · ↵ 粘贴 · ⇧↵ 纯文本</span></footer>
    {state && !state.shortcutRegistered && <div className="eco-warning">{state.shortcut} 未注册成功，请检查快捷键占用。可从「编辑 → 剪贴板历史」打开。</div>}
    {inspecting && <div className="eco-modal-backdrop"><section className="eco-dialog" role="dialog" aria-modal="true" aria-labelledby="eco-preview-title">
      <header><strong id="eco-preview-title">内容预览与备注</strong><button aria-label="关闭预览" onClick={() => setInspecting(undefined)}><X size={18} /></button></header>
      <div className="eco-detail">{!detail ? <p>正在读取完整内容…</p> : detail.image ? <img src={detail.image} alt="完整剪贴板图片" /> : <pre>{detail.files.length ? detail.files.join('\n') : detail.text}</pre>}</div>
      {message && <p role="alert">{message}</p>}
      <form onSubmit={event => { event.preventDefault(); void run(async () => { await api.annotate(inspecting.id, note, noteGroup ? Number(noteGroup) : undefined); setInspecting(undefined) }, '已保存备注与分组') }}>
        <label>备注<textarea aria-label="备注" value={note} onChange={event => setNote(event.target.value)} maxLength={2000} placeholder="添加备注，之后可以搜索找到" /></label>
        <label>分组<select aria-label="分组" value={noteGroup} onChange={event => setNoteGroup(event.target.value)}><option value="">未分组</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
        <div className="eco-dialog-actions"><button type="button" onClick={() => copy(inspecting)}>复制原内容</button><button type="submit" className="eco-primary" disabled={busy}>保存</button></div>
      </form>
    </section></div>}
    {newGroup && <div className="eco-modal-backdrop"><section className="eco-dialog eco-small-dialog" role="dialog" aria-modal="true" aria-labelledby="eco-group-title"><header><strong id="eco-group-title">新增分组</strong><button aria-label="关闭分组对话框" onClick={() => setNewGroup(false)}><X size={18} /></button></header>{message && <p role="alert">{message}</p>}<form onSubmit={event => { event.preventDefault(); void run(async () => { await api.createGroup(groupName); setNewGroup(false) }, '已创建分组') }}><label>分组名称<input aria-label="分组名称" value={groupName} onChange={event => setGroupName(event.target.value)} maxLength={30} placeholder="例如：常用回复、代码片段" /></label><div className="eco-dialog-actions"><button type="button" onClick={() => setNewGroup(false)}>取消</button><button type="submit" className="eco-primary" disabled={!groupName.trim() || busy}>创建</button></div></form></section></div>}
  </main>
}
