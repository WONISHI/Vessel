import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { scanWorkspaceActivity } from '@main/workspace/activity-scan'
it('uses Rust file enumeration and excludes generated directories before collecting metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vessel-activity-'))
  try {
    await mkdir(join(root, 'notes/deep'), { recursive: true })
    await mkdir(join(root, 'dist'))
    await mkdir(join(root, 'node_modules'))
    await writeFile(join(root, 'notes/deep/中文.md'), 'note')
    await writeFile(join(root, 'dist/bundle.js'), 'output')
    await writeFile(join(root, 'node_modules/dependency.js'), 'dependency')
    const result = await scanWorkspaceActivity(root)
    expect(Object.values(result).reduce((sum, day) => sum + day.create, 0)).toBe(1)
    expect(Object.values(result).reduce((sum, day) => sum + day.update, 0)).toBe(1)
  } finally { await rm(root, { recursive: true, force: true }) }
})
