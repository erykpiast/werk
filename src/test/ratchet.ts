#!/usr/bin/env bun
/**
 * The ratchet: rules that the code does not meet yet cannot get worse. ratchet.json holds the
 * debt per file, and a file fails when it holds more than that. A file with no entry has none,
 * so new code meets the rules in full.
 *
 * `types`: the errors of the strict type check over all code, with the read from an array or a
 * map that can return nothing (#how-typecheck).
 * `lint`: each `any` (#how-typecheck), and each file that the formatter would change (#how-lint).
 *
 * Usage: bun src/test/ratchet.ts types|lint [--update]
 * `--update` writes the lower counts after a repair. It never raises a count.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Counts, compare, countByFile, lowered, total, tscErrorFiles } from './ratchet-count.ts'

const ROOT = join(import.meta.dir, '..', '..')
const BASELINE = join(import.meta.dir, 'ratchet.json')

type Rule = 'types' | 'any' | 'format'
const WHAT: Record<Rule, { label: string; repair: (file: string) => string }> = {
  types: {
    label: 'strict type errors',
    repair: (f) => `npx tsc --noEmit --noUncheckedIndexedAccess --checkJs --pretty false | grep '^${f}('`,
  },
  any: { label: 'uses of any', repair: (f) => `npx biome lint --only=suspicious/noExplicitAny ${f}` },
  format: { label: 'unformatted files', repair: (f) => `make fix FILES="${f}"` },
}

function run(tool: string, args: string[]): { out: string; code: number; err: string } {
  const p = Bun.spawnSync([join(ROOT, 'node_modules', '.bin', tool), ...args], { cwd: ROOT })
  return { out: p.stdout.toString(), err: p.stderr.toString(), code: p.exitCode }
}

function biomeFiles(args: string[], category: string): string[] {
  const p = run('biome', [...args, '--reporter=json', '--max-diagnostics=none'])
  // A run that prints no report is a broken run, not a clean one.
  let report: { diagnostics: { category: string; location: { path: string } }[] }
  try {
    report = JSON.parse(p.out)
  } catch {
    throw new Error(`ratchet: biome ${args.join(' ')} printed no report:\n${p.err}`)
  }
  return report.diagnostics.filter((d) => d.category === category).map((d) => d.location.path)
}

const MEASURE: Record<Rule, () => Counts> = {
  types: () => {
    const p = run('tsc', ['--noEmit', '--noUncheckedIndexedAccess', '--checkJs', '--pretty', 'false'])
    const files = tscErrorFiles(p.out)
    if (p.code !== 0 && files.length === 0) throw new Error(`ratchet: tsc failed with no error line:\n${p.out}${p.err}`)
    return countByFile(files)
  },
  any: () => countByFile(biomeFiles(['lint', '--only=suspicious/noExplicitAny'], 'lint/suspicious/noExplicitAny')),
  format: () => countByFile(biomeFiles(['format'], 'format')),
}

const SETS: Record<string, Rule[]> = { types: ['types'], lint: ['any', 'format'] }

const [set, flag] = process.argv.slice(2)
const rules = SETS[set ?? '']
if (!rules) {
  console.error(`usage: bun src/test/ratchet.ts ${Object.keys(SETS).join('|')} [--update]`)
  process.exit(2)
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Partial<Record<Rule, Counts>>
let failed = false
for (const rule of rules) {
  const now = MEASURE[rule]()
  // A rule with no record yet takes the current state as its debt.
  const base = baseline[rule] ?? (flag === '--update' ? now : {})
  const { grown, shrunk } = compare(base, now)
  const { label, repair } = WHAT[rule]
  for (const c of grown) console.error(`ratchet: ${c.file} has ${c.now} ${label}, ${c.was} allowed. See them: ${repair(c.file)}`)
  if (grown.length) failed = true
  console.log(`ratchet: ${total(now)} ${label} (${total(base)} allowed)`)
  if (flag === '--update') baseline[rule] = lowered(base, now)
  else if (shrunk.length)
    console.log(`ratchet: ${label} fell in ${shrunk.length} file(s). Record it: bun src/test/ratchet.ts ${set} --update`)
}
if (flag === '--update') writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`)
if (failed) process.exit(1)
