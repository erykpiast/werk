// The colour-literal lint rules (#how-lint-plugins). Each rule is a GritQL plugin that Biome runs,
// so a test runs the real Biome on a fixture project and reads which lines it reports. Quiet when
// wrong: a rule that stops matching looks like clean code, so each case names what is and is not
// reported.
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scratchDir } from './test/harness.ts'

const root = join(import.meta.dir, '..')
const biome = join(root, 'node_modules', '.bin', 'biome')
const RULES = ['colour-literal-css.grit', 'colour-literal-js.grit']

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Lint one fixture file in its own project, with only the plugin rules on. The 1-based lines Biome reports. */
function reported(file: string, source: string): number[] {
  const dir = scratchDir('werk-lint-')
  scratch.push(dir)
  const config = { linter: { rules: { recommended: false } }, plugins: RULES.map((r) => join(root, 'lint-rules', r)) }
  writeFileSync(join(dir, 'biome.json'), JSON.stringify(config))
  writeFileSync(join(dir, file), source)
  const run = Bun.spawnSync([biome, 'lint', '--reporter=json', '--max-diagnostics=100', file], { cwd: dir })
  const out = JSON.parse(run.stdout.toString()) as { diagnostics: { category: string; location: { start: { line: number } } }[] }
  return out.diagnostics.filter((d) => d.category === 'plugin').map((d) => d.location.start.line)
}

describe('the colour literal rule for script code', () => {
  test('a hex value in a string is reported, and a theme variable is not', () => {
    expect(reported('a.js', "const a = '#e3b341'\nconst b = 'var(--decided)'\n")).toEqual([1])
  })

  test('rgb(), rgba() and hsl() values are reported in strings and in template text', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text with a placeholder in it
    const src = 'const a = "rgba(0, 0, 0, .5)"\nconst b = `<b style="color: hsl(10 20% 30%)">${1}</b>`\nconst c = `fill="#fff"`\n'
    expect(reported('a.js', src)).toEqual([1, 2, 3])
  })

  test('a selector or a card id that starts like a hex value is not a colour', () => {
    expect(reported('a.js', "page.locator('#dead-bar')\nconst id = 'see #abc12'\n")).toEqual([])
  })
})

describe('the colour literal rule for style sheets', () => {
  test('a hex value outside the theme block is reported, and the same value inside it is not', () => {
    const css = ':root {\n  --bg: #0d1117;\n  --wash: rgba(0, 0, 0, .5);\n}\na {\n  color: #fff;\n  border-color: var(--bg);\n}\n'
    expect(reported('a.css', css)).toEqual([6])
  })

  test('rgba() and hsl() values outside the theme block are reported', () => {
    expect(reported('a.css', 'a {\n  background: rgba(0 0 0 / .5);\n  outline: 1px solid hsl(10 20% 30%);\n}\n')).toEqual([2, 3])
  })
})

describe('the lint configuration', () => {
  test('lists both colour rules, and each rule file exists', () => {
    const config = readFileSync(join(root, 'biome.jsonc'), 'utf8')
    for (const rule of RULES) {
      expect(config).toContain(`./lint-rules/${rule}`)
      expect(readFileSync(join(root, 'lint-rules', rule), 'utf8')).toContain('register_diagnostic')
    }
  })
})
