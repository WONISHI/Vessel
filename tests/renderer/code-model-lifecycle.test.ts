import { expect, it, vi } from 'vitest'
import { getOwnedCodeModels, onOwnedCodeModelsChange, retainCodeModel } from '@/components/core/canvas/session/code-model'
it('keeps a split document model alive until both editors are released', async () => {
  const model = { isDisposed: () => false, dispose: vi.fn() }
  const first = retainCodeModel({ getModel: () => model } as any)
  const second = retainCodeModel({ getModel: () => model } as any)
  first(); await Promise.resolve()
  expect(model.dispose).not.toHaveBeenCalled()
  second(); await Promise.resolve()
  expect(model.dispose).toHaveBeenCalledOnce()
})

it('exposes only owned tab models to search and notifies on the final release', async () => {
  const model = { isDisposed: () => false, dispose: vi.fn() }
  const listener = vi.fn()
  const subscription = onOwnedCodeModelsChange(listener)
  const release = retainCodeModel({ getModel: () => model } as any)
  const split = retainCodeModel({ getModel: () => model } as any)
  expect(getOwnedCodeModels()).toEqual([model])
  expect(listener).toHaveBeenCalledTimes(1)
  release(); await Promise.resolve()
  expect(getOwnedCodeModels()).toEqual([model])
  split(); await Promise.resolve()
  expect(getOwnedCodeModels()).toEqual([])
  expect(listener).toHaveBeenCalledTimes(2)
  subscription.dispose()
})
