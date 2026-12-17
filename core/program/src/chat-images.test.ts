import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRecords, type Script, type Step } from '@werk/fake-agent'
import { ATTACHMENTS_PATH, TOKEN_HEADER } from '@werk/wire'
import { type Core, startCore } from './core.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { testPorts, tmpProject } from './testkit.ts'
import { call, WireError } from './wire-client.ts'

let scratch: string
let scriptPath: string
let dir: string
const cleanups: (() => void | Promise<void>)[] = []

beforeEach(async () => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'werk-images-')))
  scriptPath = join(scratch, 'script.json')
  process.env.WERK_FAKE_SCRIPT = scriptPath
  const project = tmpProject('shop')
  dir = project.dir
  cleanups.push(
    project.dispose,
    () => rmSync(scratch, { recursive: true, force: true }),
    () => void delete process.env.WERK_FAKE_SCRIPT,
  )
  await createMap(dir)
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } } satisfies Script))
const init = (id: string, commands?: string[]): Step => ({
  event: { type: 'system', subtype: 'init', session_id: id, ...(commands ? { slash_commands: commands } : {}) },
})
const result = (): Step => ({ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0, duration_ms: 1 } })
const open = async (): Promise<Core> => {
  const core = await startCore({ root: dir, ports: testPorts() })
  cleanups.push(() => core.stop())
  return core
}
async function until(test: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (test()) return
    await Bun.sleep(25)
  }
  throw new Error(`timed out waiting for ${what}`)
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const upload = (core: Core, body: BodyInit, token: string | null = core.token) =>
  fetch(`${core.url}${ATTACHMENTS_PATH}`, { method: 'POST', body, headers: token === null ? {} : { [TOKEN_HEADER]: token } })

test('the commands of the most recent start are kept without the slash, and the read needs no token', async () => {
  play([init('s1', ['compact', '/review']), result()], [init('s2'), result()])
  const core = await open()
  expect(await call(core.url, 'chat.commands', {})).toEqual({ conversation: 'chat', commands: [] })
  const raw = await fetch(`${core.url}/api/chat.commands`, { method: 'POST', body: '{}' })
  expect(raw.status).toBe(200)

  await call(core.url, 'chat.send', { message: 'one' })
  await until(() => readRecords(scriptPath).some((r) => r.kind === 'message'), 'the first message')
  await until(() => existsSync(join(mapPaths(dir).chat, 'chat.session')), 'the session')
  expect(await call(core.url, 'chat.commands', {})).toEqual({ conversation: 'chat', commands: ['compact', 'review'] })
  const refused = await call(core.url, 'chat.commands', { conversation: '../x' }).catch((e) => e)
  expect(refused).toBeInstanceOf(WireError)
})

test('a PNG is stored under a new plain name in a folder with its own ignore file, and is served back by that name', async () => {
  const core = await open()
  const answer = (await (await upload(core, PNG)).json()) as { ok: true; result: { name: string } }
  const { name } = answer.result
  expect(name).toMatch(/^[0-9a-z]+-[0-9a-f]{12}\.png$/)
  const folder = mapPaths(dir).attachments
  expect(readdirSync(folder).sort()).toEqual(['.gitignore', name].sort())
  expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toBe('*\n')
  const served = await fetch(`${core.url}${ATTACHMENTS_PATH}/${name}`)
  expect(served.headers.get('content-type')).toBe('image/png')
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG)
  // Only plain stored names are served.
  for (const bad of ['.gitignore', '..%2Fcore.json', '%2E%2E%2Flog.jsonl', 'nothing.png', '%E0%A4%A']) {
    expect((await fetch(`${core.url}${ATTACHMENTS_PATH}/${bad}`)).status).toBe(404)
  }
})

test('a text file with a png name is refused and nothing is stored; an upload needs the token', async () => {
  const core = await open()
  const text = await upload(core, new File(['not an image at all'], 'shot.png', { type: 'image/png' }))
  expect(text.status).toBe(400)
  expect(((await text.json()) as { error: string }).error).toContain('not a PNG, JPEG, GIF or WebP image')
  expect(existsSync(mapPaths(dir).attachments)).toBe(false)
  expect((await upload(core, PNG, null)).status).toBe(403)
  expect((await upload(core, '')).status).toBe(400)
  const big = await fetch(`${core.url}${ATTACHMENTS_PATH}`, {
    method: 'POST',
    headers: { [TOKEN_HEADER]: core.token },
    body: new Uint8Array(20 * 1024 * 1024 + 1),
  })
  expect(big.status).toBe(400)
  expect(((await big.json()) as { error: string }).error).toContain('20 MB')
})

test('a turn with images names each stored path and asks the agent to open it, and a name the server never stored is refused', async () => {
  play([init('s1'), result()])
  const core = await open()
  const { name } = ((await (await upload(core, PNG)).json()) as { result: { name: string } }).result
  for (const bad of ['unknown.png', '../x.png', 'abc-123456789abc.png'])
    expect(
      await call(core.url, 'chat.send', { message: 'x [Image #1]', images: [{ token: '[Image #1]', name: bad }] }).catch((e) => e),
    ).toBeInstanceOf(WireError)
  expect(readRecords(scriptPath).filter((r) => r.kind === 'launch')).toHaveLength(0)

  await call(core.url, 'chat.send', { message: 'look [Image #1]', images: [{ token: '[Image #1]', name }] })
  await until(() => readRecords(scriptPath).some((r) => r.kind === 'message'), 'the message')
  const text = readRecords(scriptPath).find((r) => r.kind === 'message')?.text ?? ''
  expect(text).toContain(
    `look [Image #1]\n\n[Image #1] is the image at ${join(mapPaths(dir).attachments, name)}\nOpen each image with your Read tool`,
  )
  const read = (await call(core.url, 'chat.read', {})) as { messages: { kind: string; text: string }[] }
  expect(read.messages.some((m) => m.kind === 'tooling' && m.text.startsWith('[Image #1] is the image at '))).toBe(true)
})
