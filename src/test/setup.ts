/**
 * Loaded by bunfig.toml before any test file. Two guarantees for the whole run:
 *
 * 1. WERK_LOG and WERK_BOARD point into a scratch directory. Every project file a test
 *    touches without a path of its own — the log, the board, the conversations, allow.json
 *    and asks.jsonl — is found from these, so they have to be set before any test runs.
 * 2. A fake `claude` is first on PATH. Anything that spawns `claude` gets the script in
 *    fake-claude.ts, never the real CLI. See #werk-test-behaviours-agent.
 * 3. One happy-dom window is registered before any test file loads, so React finds a DOM.
 *    The runtime's network, stream and timer globals are put back after it, so a server
 *    test gets Bun's fetch, not the DOM's. The document is emptied after every test, also
 *    when the test fails. See #how-test-globals.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterEach } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'werk-test-'))
const werk = join(root, '.werk')
mkdirSync(werk, { recursive: true })
process.env.WERK_LOG = join(werk, 'log.jsonl')
process.env.WERK_BOARD = join(werk, 'board.jsonl')
process.env.WERK_PIPELINE = join(werk, 'pipeline.jsonl')
process.env.WERK_TEST_ROOT = root
// #build-tree-ports: the port leases of a test process are its own, so a test tree never holds a
// range that a real build of this machine needs, and the tests of two processes never run out of ranges.
process.env.WERK_PORT_LEASES = join(root, 'ports')
// A rerun of a red check never waits for a quiet machine in a test.
process.env.WERK_LOAD_WAIT_MS = '0'
// A test never probes the real model provider (#how-test-no-external).
process.env.WERK_NO_CONNECTION_WATCH = '1'
// The project list lives in the person's own config folder. A test never touches it.
process.env.WERK_CONFIG_DIR = join(root, 'config')
delete process.env.WERK_DEV
// The chat agent that runs the tests carries the tag of its conversation (#chat-proposer-told).
// A test that appends an event is not that conversation.
delete process.env.WERK_CONVO
// The agent that runs the tests carries its role and its session tag (#how-agent-role). With the
// assistant's role, every map write of a test would be refused (#how-test-env).
delete process.env.WERK_ROLE
delete process.env.WERK_SESSION
// #pipe-affected-tests: the change set of the run that runs the tests is not a test's own.
delete process.env.WERK_CHANGED_SINCE

const bin = join(root, 'bin')
mkdirSync(bin, { recursive: true })
const fake = join(bin, 'claude')
writeFileSync(fake, `#!/bin/sh\nexec bun ${JSON.stringify(join(import.meta.dir, 'fake-claude.ts'))} "$@"\n`)
chmodSync(fake, 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`
process.env.WERK_FAKE_BIN = bin

// The globals server code needs from the runtime. happy-dom brings its own of each.
const RUNTIME_GLOBALS = [
  'fetch',
  'Request',
  'Response',
  'Headers',
  'FormData',
  'File',
  'Blob',
  'URL',
  'WebSocket',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'queueMicrotask',
] as const
const g = globalThis as Record<string, unknown>
const runtime = new Map(RUNTIME_GLOBALS.map((k) => [k, g[k]]))
GlobalRegistrator.register()
for (const [k, v] of runtime) g[k] = v

afterEach(() => {
  document.head.replaceChildren()
  document.body.replaceChildren()
})
