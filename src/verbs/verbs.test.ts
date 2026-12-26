// The behaviours of #how-verb-registry, run through the real command line. The ticket check is
// a subverb of ticket (#agents-cli-tickets); its tests are in ticket-cli.test.ts.
import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { cli, scratchDir } from '../test/harness.ts'
import { findVerb, loadVerbs, registeredVerbs, registerVerb } from '../verbs.ts'

function run(...args: string[]) {
  const dir = scratchDir('werk-verbs-')
  return {
    dir,
    ...cli(
      args.map((a) => a.replace('$DIR', dir)),
      { cwd: dir, log: join(dir, 'log.jsonl') },
    ),
  }
}

describe('verb registry', () => {
  test('1. loading the verbs folder registers each verb, ticket among them', async () => {
    await loadVerbs()
    expect(findVerb('ticket')).toBeDefined()
    expect(findVerb('ticket-check')).toBeUndefined()
    expect(registeredVerbs().map((v) => v.name)).toEqual(
      registeredVerbs()
        .map((v) => v.name)
        .sort(),
    )
  })

  test('2. a second registration of a name replaces the first', async () => {
    await loadVerbs()
    const original = findVerb('ticket')!
    registerVerb({ name: 'ticket', summary: 'x', run: () => [] })
    expect(findVerb('ticket')!.summary).toBe('x')
    registerVerb(original)
  })

  test('3. help prints the registered verbs', () => {
    const out = run('help')
    expect(out.stdout).toContain('werk ticket list')
    expect(out.stdout).toContain('werk ticket check')
  })

  test('4. an unknown verb is refused', () => {
    const out = run('no-such-verb')
    expect(out.code).toBe(1)
    expect(out.stderr).toContain('unknown command "no-such-verb"')
  })
})
