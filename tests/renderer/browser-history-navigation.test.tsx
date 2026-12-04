import type { PropsWithChildren } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HistorySheet } from '@/pages/browser/components/history-sheet/components/history-sheet'
import { HistoryInput } from '@/pages/browser/components/history-input/components/history-input'

vi.mock('@/features/layout/use-dialog-layout', () => ({ useDialogLayout: () => ({ sheetStyle: {} }) }))
vi.mock('@/components/ui/scroll-area', () => ({ ScrollArea: ({ children }: PropsWithChildren) => <div>{children}</div> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const entry = { id: 1, title: 'Example', url: 'https://example.com/page', visitedAt: Date.now(), bookmarked: true }

it('puts search first and keeps Enter and arrow navigation aligned with the reordered history rows', async () => {
  const records = [{ ...entry, title: 'Element Plus Table' }, { ...entry, id: 2, title: 'Element Plus Icon', url: 'https://example.com/icon' }]
  vi.stubGlobal('electronAPI', { listBrowserHistory: vi.fn(async () => records) })
  const navigate = vi.fn()
  render(<form><HistoryInput aria-label="地址" value="element plus" onChange={vi.fn()} onNavigate={navigate} /></form>)
  const input = screen.getByRole('combobox')
  fireEvent.focus(input)
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(3))
  const rows = screen.getAllByRole('option')
  rows.forEach(row => { row.scrollIntoView = vi.fn() })
  expect(rows[0].textContent).toContain('element plus')
  expect(rows[0].getAttribute('aria-selected')).toBe('true')
  expect(rows[1].textContent).toContain('Element Plus Table')
  expect(rows[2].textContent).toContain('Element Plus Icon')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(navigate).toHaveBeenLastCalledWith('element plus', false)
  fireEvent.focus(input)
  screen.getAllByRole('option').forEach(row => { row.scrollIntoView = vi.fn() })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(input.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id)
  fireEvent.keyDown(input, { key: 'Enter', metaKey: true })
  expect(navigate).toHaveBeenLastCalledWith(records[0].url, true)
})

it.each(['icon', 'title', 'url', 'time', 'bookmark'])('opens a history record by clicking its %s', target => {
  const navigate = vi.fn(), close = vi.fn()
  render(<HistorySheet open onOpenChange={close} entries={[entry]} onDelete={vi.fn()} onNavigate={navigate} />)
  const button = screen.getByRole('button', { name: '打开记录 Example' })
  const element = target === 'icon' ? button.querySelector('img')!
    : target === 'title' ? screen.getByText('Example')
    : target === 'url' ? screen.getByText('example.com/page')
    : target === 'time' ? button.querySelector('time')!
    : screen.getByLabelText('已收藏')
  fireEvent.click(element)
  expect(navigate).toHaveBeenCalledExactlyOnceWith(entry.url)
  expect(close).toHaveBeenCalledExactlyOnceWith(false)
})

it('deletes a record without navigating or closing the history sheet', () => {
  const navigate = vi.fn(), close = vi.fn(), remove = vi.fn()
  render(<HistorySheet open onOpenChange={close} entries={[entry]} onDelete={remove} onNavigate={navigate} />)
  fireEvent.click(screen.getByRole('button', { name: '删除记录 Example', hidden: true }))
  expect(remove).toHaveBeenCalledExactlyOnceWith(entry.id)
  expect(navigate).not.toHaveBeenCalled()
  expect(close).not.toHaveBeenCalled()
})

it('shows a loading placeholder instead of the empty hint while history is still loading', () => {
  const view = render(<HistorySheet open onOpenChange={vi.fn()} entries={[]} loading onDelete={vi.fn()} onNavigate={vi.fn()} />)
  expect(screen.getByRole('status', { name: '正在加载浏览记录…' })).toBeTruthy()
  expect(screen.queryByText('暂无浏览记录')).toBeNull()
  view.rerender(<HistorySheet open onOpenChange={vi.fn()} entries={[]} loading={false} onDelete={vi.fn()} onNavigate={vi.fn()} />)
  expect(screen.queryByRole('status', { name: '正在加载浏览记录…' })).toBeNull()
  expect(screen.getByText('暂无浏览记录')).toBeTruthy()
  view.rerender(<HistorySheet open onOpenChange={vi.fn()} entries={[entry]} loading onDelete={vi.fn()} onNavigate={vi.fn()} />)
  expect(screen.queryByRole('status', { name: '正在加载浏览记录…' })).toBeNull()
  expect(screen.getByRole('button', { name: '打开记录 Example' })).toBeTruthy()
})
