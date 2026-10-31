import { describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pipelineStamp, stampLabel } from './stamp.ts'
import { git, makeRepo } from './testing/fixture.ts'

describe('the pipeline stamp (#pipe-stamp)', () => {
  test('a clean pipeline is its commit; a change to the map data is not a pipeline change', async () => {
    const root = makeRepo({ 'src/a.ts': 'one\n', 'notes.md': 'x\n' })
    writeFileSync(join(root, 'notes.md'), 'changed\n')
    const s = await pipelineStamp(root)
    expect(s).toEqual({ commit: git(root, 'rev-parse', 'HEAD') })
    expect(stampLabel(s)).toBe(s!.commit.slice(0, 8))
  })

  test('uncommitted pipeline code gets a hash, and its patch is kept under that hash', async () => {
    const root = makeRepo({ 'src/a.ts': 'one\n' })
    writeFileSync(join(root, 'src/a.ts'), 'two\n')
    mkdirSync(join(root, 'prompts'))
    writeFileSync(join(root, 'prompts/new.md'), 'a new prompt\n')
    const dir = join(root, 'stamps')
    const s = (await pipelineStamp(root, dir))!
    expect(s.dirty).toMatch(/^[0-9a-f]{12}$/)
    const patch = readFileSync(join(dir, `${s.commit.slice(0, 12)}-${s.dirty}.patch`), 'utf8')
    expect(patch).toContain('+two')
    expect(patch).toContain('+a new prompt')
    // The same change gives the same hash.
    expect((await pipelineStamp(root, dir))!.dirty).toBe(s.dirty)
  })

  test('a folder that is not a git checkout has no stamp', async () => {
    expect(await pipelineStamp('/')).toBeUndefined()
  })
})
