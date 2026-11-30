import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { BookmarkIcon } from '@/pages/browser/components/bookmark-bar/components/bookmark-icon'
afterEach(cleanup)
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
