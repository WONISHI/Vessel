import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Image } from '@/components/ui/image'
import { normalizeSvg } from '@/components/ui/image/components/image-shared'
import { useImageToolboxState } from '@/components/image-toolbox/hooks/use-image-toolbox-state'
import { useImageToolboxActions } from '@/components/image-toolbox/hooks/use-image-toolbox-actions'

vi.mock('@/lib/image/image-ocr', () => ({ recognizeImage: vi.fn() }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const svg = '<svg viewBox="0 0 160 80"><text x="10" y="30">SVG 中文</text><path fill="#18a34a" d="M0 40h160v40H0z"/></svg>'
const decode = (source: string) => decodeURIComponent(source.slice(source.indexOf(',') + 1))

it.each([
  ['markup', svg],
  ['XML markup', '\ufeff <?xml version="1.0" encoding="UTF-8"?>' + svg],
  ['encoded URL', 'data:image/svg+xml,' + encodeURIComponent(svg)],
  ['base64 URL', 'data:image/svg+xml;base64,' + btoa(String.fromCharCode(...new TextEncoder().encode(svg)))],
])('normalizes %s SVG without losing Unicode, viewBox or colors', (_name, input) => {
  const source = normalizeSvg(input)!
  expect(source).toMatch(/^data:image\/svg\+xml;charset=utf-8,/)
  const document = new DOMParser().parseFromString(decode(source), 'image/svg+xml')
  expect(document.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg')
  expect(document.documentElement.getAttribute('viewBox')).toBe('0 0 160 80')
  expect(document.querySelector('text')?.textContent).toBe('SVG 中文')
  expect(document.querySelector('path')?.getAttribute('fill')).toBe('#18a34a')
})

it('renders inline SVG in the image component and opens the same vector source in the lightbox', async () => {
  render(<Image src={svg} alt="矢量图预览" loading="eager" resizable={false} />)
  const image = await screen.findByRole('img', { name: '矢量图预览' })
  const source = image.getAttribute('src')
  expect(source).toMatch(/^data:image\/svg\+xml/)
  expect(document.querySelector('text')).toBeNull()
  fireEvent.load(image)
  fireEvent.doubleClick(image)
  expect(await screen.findByRole('dialog', { name: '矢量图预览' })).toBeTruthy()
  expect(screen.getAllByRole('img', { name: '矢量图预览' }).every(element => element.getAttribute('src') === source)).toBe(true)
})

it.each(['image/svg+xml', '', 'application/octet-stream'])('imports SVG into the image toolbox with MIME %s', async type => {
  vi.stubGlobal('Image', class { naturalWidth = 160; naturalHeight = 80; src = ''; decode = async () => {} })
  const { result } = renderHook(() => {
    const state = useImageToolboxState({ initialTool: 'resize' })
    return { state, actions: useImageToolboxActions(state, {}) }
  })
  const file = new File([svg], '图标.SVG', { type })
  await act(() => result.current.actions.readFile(file, false))
  expect(result.current.state.meta.name).toBe('图标.SVG')
  expect(result.current.state.size).toEqual({ width: 160, height: 80 })
  expect(decode(result.current.state.image)).toContain('SVG 中文')
  await act(() => result.current.actions.readFile(file, true))
  expect(result.current.state.layer).toMatch(/^data:image\/svg\+xml/)
})

it('keeps the import size limit and rejects unsupported file formats', async () => {
  const { result } = renderHook(() => useImageToolboxActions(useImageToolboxState({ initialTool: 'resize' }), {}))
  const oversized = new File([svg], 'large.svg', { type: 'image/svg+xml' })
  Object.defineProperty(oversized, 'size', { value: 30_000_001 })
  await expect(result.current.readFile(oversized, false)).rejects.toThrow('30 MB')
  await expect(result.current.readFile(new File(['text'], 'note.txt', { type: 'text/plain' }), false)).rejects.toThrow('SVG')
})
