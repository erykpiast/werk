import { expect, test } from 'bun:test'

test('the run has no setting of werk, of the agent or of git, and a fresh home folder', () => {
  const names = Object.keys(process.env)
  expect(names.filter((n) => n.startsWith('WERK_') && n !== 'WERK_PORT_FIRST' && n !== 'WERK_PORT_LAST')).toEqual([])
  expect(names.filter((n) => n.startsWith('CLAUDE') || n.startsWith('ANTHROPIC_') || n.startsWith('GIT_'))).toEqual([])
  expect(process.env.HOME).toContain('werk-test-home-')
})

test('a process a test starts finds the fake agent when it asks for the real one', async () => {
  const proc = Bun.spawn(['claude'], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
  expect(code).toBe(2)
  expect(err).toContain('fake agent')
})

test('the shell a test starts finds the fake agent too', async () => {
  const proc = Bun.spawn(['sh', '-c', 'claude 2>&1; echo "home=$HOME"'], { stdin: 'ignore', stdout: 'pipe' })
  const out = await new Response(proc.stdout).text()
  expect(out).toContain('fake agent')
  expect(out).toContain('home=')
  expect(out).toContain('werk-test-home-')
})
