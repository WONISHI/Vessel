// Adapted from EcoPaste ClipboardCard / TextCard / FilesCard (Apache-2.0).
// Electron adapter, Lucide icons and scoped CSS: Vessel contributors.
import type { ClipboardEntry } from '@vessel/type'
import { Copy, Eye, File, Globe, Image, Pin, Star, Trash2, Type } from 'lucide-react'
import { useEffect, useRef } from 'react'
import Highlight from './highlight'

import { kindLabels } from './kinds'
const icons = { text: Type, link: Globe, color: Type, image: Image, files: File }

export function ClipboardCard({ entry, active, index, keyword, group, select, paste, copy, pin, favorite, inspect, remove }: {
  entry: ClipboardEntry; active: boolean; index: number; keyword: string; group?: string
  select: () => void; paste: () => void; copy: () => void; pin: () => void; favorite: () => void; inspect: () => void; remove: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest' }) }, [active])
  const Icon = icons[entry.kind]
  const date = new Date(entry.createdAt)
  return <article ref={ref} role="option" aria-selected={active} className={`eco-card${active ? ' is-selected' : ''}`} onClick={event => {
    if ((event.target as Element).closest('button')) return
    select(); paste()
  }}>
    <header className="eco-card-meta">
      <span><Icon size={14} />{kindLabels[entry.kind]}{group && <b className="eco-group-label">{group}</b>}{entry.pinned && <Pin size={12} />}{entry.favorite && <Star size={12} className="eco-star" fill="currentColor" />}</span>
      <time dateTime={date.toISOString()}>{date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })} {date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
      <div className="eco-card-actions">
        <button aria-label="复制这条记录" title="复制" onClick={copy}><Copy size={15} /></button>
        <button aria-label="预览与备注" title="预览与备注 · Space" onClick={inspect}><Eye size={15} /></button>
        <button aria-label={entry.favorite ? '取消收藏' : '收藏记录'} title={entry.favorite ? '取消收藏' : '收藏'} className={entry.favorite ? 'eco-star' : ''} onClick={favorite}><Star size={15} fill={entry.favorite ? 'currentColor' : 'none'} /></button>
        <button aria-label={entry.pinned ? '取消固定记录' : '固定记录'} title="固定 / 取消固定" onClick={pin}><Pin size={15} /></button>
        <button aria-label="删除记录" title="删除" className="eco-danger" onClick={remove}><Trash2 size={15} /></button>
      </div>
    </header>
    <button className="eco-card-content" aria-label={`粘贴${kindLabels[entry.kind]}：${entry.preview.slice(0, 60) || '剪贴板图片'}`} onFocus={select} onClick={() => { select(); paste() }}>
      {entry.kind === 'image' ? <div className="eco-image">{entry.thumbnail ? <img src={entry.thumbnail} alt="剪贴板图片预览" loading="lazy" /> : <Image size={32} />}</div>
        : entry.kind === 'files' ? <div className="eco-files">{(entry.files.length ? entry.files : [entry.preview]).slice(0, 4).map((path, i) => <span key={i} title={path}><File size={18} /><Highlight text={path.split(/[\\/]/).pop() || path} keyword={keyword} /></span>)}{entry.files.length > 4 && <small>另有 {entry.files.length - 4} 个文件</small>}</div>
          : <div className={`eco-text${entry.kind === 'link' ? ' eco-link' : ''}`}>{entry.kind === 'color' && <i className="eco-color" style={{ background: entry.preview.trim() }} />}<Highlight text={entry.preview} keyword={keyword} /></div>}
      {entry.note && <div className="eco-note"><Highlight text={entry.note} keyword={keyword} /></div>}
    </button>
    <div className="eco-card-bottom"><span>{entry.kind === 'files' ? `${entry.files.length} 个文件` : entry.kind === 'image' ? `${Math.max(1, Math.round(entry.size / 1024))} KB` : `${entry.characters.toLocaleString()} 字符`}</span>{index < 9 && <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'}{index + 1}</kbd>}</div>
  </article>
}
