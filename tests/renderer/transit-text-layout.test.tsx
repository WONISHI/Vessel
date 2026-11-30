import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { TransitTextPreview } from '@/components/transit/text-preview'

vi.mock('@/components/core/canvas/variants/code/monaco', () => ({}))
vi.mock('@/components/core/canvas/variants/code/theme', () => ({ registerMonacoTheme: vi.fn() }))
vi.mock('@/features/editor-appearance/use-monaco-theme', () => ({ useMonacoTheme: () => 'light' }))
vi.mock('@monaco-editor/react', () => ({ default: ({ value, wrapperProps, height }: any) => <section data-testid="editor" {...wrapperProps} style={{ height, ...wrapperProps.style }}>{value}</section> }))
afterEach(cleanup)

it('gives the text editor a positioned fill area instead of using its content to size the preview', () => {
  render(<TransitTextPreview content={'clipboard text\nsecond line'} />)
  const editor = screen.getByTestId('editor')
  expect(editor.textContent).toBe('clipboard text\nsecond line')
  expect(editor.style.position).toBe('absolute')
  expect(editor.style.inset).toBe('0px')
  expect(editor.style.height).toBe('100%')
  expect(editor.parentElement?.classList.contains('relative')).toBe(true)
  expect(editor.parentElement?.style.flexBasis).toBe('0px')
})

it('keeps the sheet and flexible body sized even before page utility styles load', () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/renderer/src/components/transit/panel/components/transit.css', 'utf8')
  document.head.append(style)
  try {
    const view = render(<div className="transit-sheet"><header /><div className="transit-sheet-body" data-testid="body" /><footer /></div>)
    expect(getComputedStyle(view.container.firstElementChild!).display).toBe('flex')
    expect(getComputedStyle(view.container.firstElementChild!).flexDirection).toBe('column')
    const body = getComputedStyle(screen.getByTestId('body'))
    expect(body.flexGrow).toBe('1')
    expect(body.flexBasis).toBe('0px')
    expect(body.minHeight).toBe('0px')
  } finally { style.remove() }
})
