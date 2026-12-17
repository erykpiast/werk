import { afterAll, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const REPO = join(import.meta.dir, '..')
const BIOME = join(REPO, 'node_modules', '.bin', 'biome')

// A copy of the repository's Biome configuration and plugins, so a screen file with a fault is linted by the real rules.
const base = realpathSync(mkdtempSync(join(tmpdir(), 'werk-lint-')))
cpSync(join(REPO, 'biome.jsonc'), join(base, 'biome.jsonc'))
// The configuration reads the ignore file of the version control, so the copy is a repository with an empty one.
writeFileSync(join(base, '.gitignore'), '')
Bun.spawnSync(['git', 'init', '-q'], { cwd: base })
cpSync(join(REPO, 'tools', 'lint'), join(base, 'tools', 'lint'), { recursive: true })
afterAll(() => rmSync(base, { recursive: true, force: true }))

/** Lints one file at a path of the copied project, with the repository's rules. */
async function lint(path: string, source: string): Promise<{ code: number; text: string }> {
  const file = join(base, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, source)
  const proc = Bun.spawn([BIOME, 'lint', path], {
    cwd: base,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env as Record<string, string>,
  })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return { code, text: out + err }
}

const screen = (body: string) => `export const Screen = () => (\n  ${body}\n)\n`

test('a screen that names a role of the theme passes the lint', async () => {
  const result = await lint('client/src/ok.tsx', screen('<div className="bg-background text-muted-foreground border-border">ok</div>'))
  expect(result.text).not.toContain('plugin')
  expect(result.code).toBe(0)
})

test('a colour value outside the theme fails the lint, and the message names the roles to use', async () => {
  for (const [name, body] of [
    ['a hex colour in a class', '<div className="bg-[#ff0000]">x</div>'],
    ['a colour function in a style', "<div style={{ color: 'rgb(1, 2, 3)' }}>x</div>"],
    ['an oklch value in a template', '<div style={{ color: `oklch(0.5 0 0)` }}>x</div>'],
    ['a colour of the Tailwind palette', '<div className="text-red-500">x</div>'],
    ['white written as a class', '<div className="dark:bg-white">x</div>'],
  ] as const) {
    const result = await lint('client/src/colour.tsx', screen(body))
    expect(result.code, name).not.toBe(0)
    expect(result.text, name).toContain('A colour value outside the theme')
    expect(result.text, name).toContain('colour role')
  }
})

test('a native button, input, select or textarea in a screen fails the lint, and the message names the component to use', async () => {
  for (const [tag, component] of [
    ['<button type="button">x</button>', 'Button'],
    ['<input />', 'Input'],
    ['<select><option>a</option></select>', 'Select'],
    ['<textarea />', 'Textarea'],
  ] as const) {
    const result = await lint('client/src/native.tsx', screen(`<div>${tag}</div>`))
    expect(result.code, tag).not.toBe(0)
    expect(result.text, tag).toContain(`Use the ${component} component of shadcn/ui`)
  }
})

test("the component set's own files may draw a native control, and words that only look like one pass", async () => {
  expect((await lint('client/src/components/ui/button.tsx', screen('<button type="button">x</button>'))).code).toBe(0)
  expect((await lint('client/src/words.tsx', screen('<div>{"a button, an input and a select"}</div>'))).code).toBe(0)
})
