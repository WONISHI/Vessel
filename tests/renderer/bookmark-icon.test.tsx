import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { BookmarkIcon } from '@/pages/browser/components/bookmark-bar/components/bookmark-icon'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('tries conventional icons after a declared image fails and accepts newly discovered icons', () => {
  const view = render(<BookmarkIcon url="https://site.example/project" favicon="https://cdn.example/old.svg" />)
  fireEvent.error(view.container.querySelector('img')!)
  expect(view.container.querySelector('img')?.src).toBe('https://site.example/favicon.ico')
  fireEvent.error(view.container.querySelector('img')!)
  expect(view.container.querySelector('img')?.src).toBe('https://site.example/apple-touch-icon.png')
  fireEvent.error(view.container.querySelector('img')!)
  expect(view.container.querySelector('img')).toBeNull()
  view.rerender(<BookmarkIcon url="https://site.example/project" favicon="https://cdn.example/new.svg" />)
  expect(view.container.querySelector('img')?.src).toBe('https://cdn.example/new.svg')
  view.rerender(<BookmarkIcon url="https://other.example" />)
  expect(view.container.querySelector('img')?.src).toBe('https://other.example/favicon.ico')
})

it('discovers declared icons with redirects, relative paths and base URLs when conventional icons fail', async () => {
  const readBookmarkIconPage = vi.fn(async () => ({
    url: 'https://site.example/redirected/index.html',
    head: '<base href="/assets/"><link rel="icon" href="javascript:bad()"><link rel="shortcut icon" href="badge.svg?x=1&amp;y=2"><link rel="apple-touch-icon" href="touch.png">'
  }))
  vi.stubGlobal('electronAPI', { readBookmarkIconPage })
  const { container } = render(<BookmarkIcon url="https://site.example/no-default-icon" />)
  fireEvent.error(container.querySelector('img')!)
  fireEvent.error(container.querySelector('img')!)
  await waitFor(() => expect(container.querySelector('img')?.src).toBe('https://site.example/assets/badge.svg?x=1&y=2'))
  expect(readBookmarkIconPage).toHaveBeenCalledOnce()
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')?.src).toBe('https://site.example/assets/touch.png')
})

it('renders a saved source directly and reports a replacement only when its image loads', () => {
  const readBookmarkIconPage = vi.fn()
  vi.stubGlobal('electronAPI', { readBookmarkIconPage })
  const url = 'https://icons.example/page'
  const favicon = 'data:image/svg+xml,%3Csvg%2F%3E'
  const onResolved = vi.fn()
  const { container } = render(<BookmarkIcon url={url} favicon={favicon} onResolved={onResolved} />)
  expect(container.querySelector('img')?.getAttribute('src')).toBe(favicon)
  fireEvent.load(container.querySelector('img')!)
  expect(readBookmarkIconPage).not.toHaveBeenCalled()
  expect(onResolved).not.toHaveBeenCalled()
  fireEvent.error(container.querySelector('img')!)
  fireEvent.load(container.querySelector('img')!)
  expect(onResolved).toHaveBeenCalledExactlyOnceWith(url, 'https://icons.example/favicon.ico', favicon)
})
