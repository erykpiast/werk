// The resolve session's text and the reading of what it left (#build-conflict-agent).
import { describe, expect, test } from 'bun:test'
import { clip, hasMarkers, isManifest, leftOverText, resolvePrompt, resolveWhy, retryPrompt, SIDE_MAX } from './conflict-prompt.ts'

const prompt = (o: Partial<Parameters<typeof resolvePrompt>[0]> = {}) =>
  resolvePrompt({
    ticket: 'r1/02',
    title: 'Edit a card',
    files: ['src/a.ts', 'src/b.ts'],
    ours: 'feat: edit',
    theirs: 'feat: show',
    checks: ['make typecheck', 'make lint'],
    ...o,
  })

describe('the brief of the resolve session', () => {
  test('names the files, both sides and the static checks', () => {
    const p = prompt()
    expect(p).toContain('- src/a.ts\n- src/b.ts')
    expect(p).toContain('ticket r1/02, "Edit a card"\n\nfeat: edit')
    expect(p).toContain('feat: show')
    expect(p).toContain('- `make typecheck`\n- `make lint`')
  })

  test('holds the rules that keep both sides', () => {
    const p = prompt()
    expect(p).toContain('Keep the behaviour and the tests of both. Never drop a side.')
    expect(p).toContain('Do not change what a test asserts to make it pass.')
    expect(p).toContain('Never edit a lock file by hand.')
    expect(p).toContain('stop, leave the markers, and say why.')
  })

  test('says when a side has no message and the ticket has no static check', () => {
    const p = prompt({ ours: '  ', checks: [] })
    expect(p).toContain('(no commit message)')
    expect(p).toContain('This ticket has no static check.')
  })

  test('cuts a long side', () => {
    expect(prompt({ theirs: 'x'.repeat(SIDE_MAX + 1) })).toContain('[cut]')
    expect(clip('abc', 3)).toBe('abc')
  })
})

describe('what the program reads', () => {
  test('finds the markers git writes, and no rule of equals signs', () => {
    expect(hasMarkers('a\n<<<<<<< HEAD\nb\n')).toBe(true)
    expect(hasMarkers('a\n>>>>>>> main\n')).toBe(true)
    expect(hasMarkers('a\n||||||| base\n')).toBe(true)
    expect(hasMarkers('a\r\n>>>>>>>\r\n')).toBe(true)
    expect(hasMarkers('Title\n=======\n')).toBe(false)
    expect(hasMarkers("const x = '<<<<<<< HEAD'\n")).toBe(false)
  })

  test('tells a manifest or lockfile from other files', () => {
    expect(isManifest('package.json')).toBe(true)
    expect(isManifest('a/b/bun.lock')).toBe(true)
    expect(isManifest('src/package.json.ts')).toBe(false)
  })

  test('nothing wrong gives no text', () => {
    expect(leftOverText({ unmerged: [], markers: [], red: [] })).toBe('')
  })

  test('each finding is in the text', () => {
    const text = leftOverText({
      unmerged: ['a.ts'],
      markers: ['b.ts'],
      install: 'lockfile had changes',
      red: [{ cmd: 'make lint', code: 2, tail: 'bad' }],
    })
    expect(text).toContain('unmerged:\n- a.ts')
    expect(text).toContain('markers:\n- b.ts')
    expect(text).toContain('lockfile had changes')
    expect(text).toContain('`make lint` is red (exit 2):\n```\nbad\n```')
    expect(retryPrompt(text)).toContain(text)
  })

  test('the reason keeps the answer of the session', () => {
    expect(resolveWhy('red', ' both cannot hold ')).toBe('red\n\nThe resolve session answered:\nboth cannot hold')
    expect(resolveWhy('red', undefined)).toBe('red')
  })
})
