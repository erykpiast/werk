import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FAKE_AGENT_BIN, readRecords, type Script, type Step } from '@werk/fake-agent'
import { type ContractStep, runHarnessContract } from '@werk/harness-port/contract'
import { createLocalRunner } from '@werk/runner-local'
import { CLAUDE_CODE_CAPABILITIES, createClaudeCodeHarness } from './index.ts'

const FAKE = join(FAKE_AGENT_BIN, 'claude')

function toStep(step: ContractStep): Step[] {
  if ('text' in step) return [{ event: { type: 'assistant', message: { content: [{ type: 'text', text: step.text }] } } }]
  if ('tool' in step) {
    const { id, name, input, result, error } = step.tool
    return [
      { event: { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } } },
      { event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: result, is_error: error === true }] } } },
    ]
  }
  if ('ask' in step) return [{ ask: step.ask }]
  if ('end' in step) return [{ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: step.end.costUsd } }]
  return [{ crash: step.crash }]
}

function makeFixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-claude-')))
  const cwd = join(dir, 'work')
  mkdirSync(cwd)
  const scriptPath = join(dir, 'script.json')
  const base = createClaudeCodeHarness({ command: FAKE })
  const env = { PATH: process.env.PATH ?? '', WERK_FAKE_SCRIPT: scriptPath }
  const harness = {
    ...base,
    start: (options: Parameters<typeof base.start>[0], runner: Parameters<typeof base.start>[1]) => base.start({ ...options, env }, runner),
  }
  return {
    dir,
    scriptPath,
    fixture: {
      harness,
      runner: createLocalRunner(),
      cwd,
      async play(role: string, replies: ContractStep[][]) {
        const script: Script = {
          roles: {
            [role]: {
              replies: replies.map((reply, i) =>
                (i === 0 ? [{ event: { type: 'system', subtype: 'init', session_id: 's1' } } as Step] : []).concat(reply.flatMap(toStep)),
              ),
            },
          },
        }
        writeFileSync(scriptPath, JSON.stringify(script))
      },
      cleanup: () => rmSync(dir, { recursive: true, force: true }),
    },
  }
}

runHarnessContract('claude code adapter, through the fake agent', () => makeFixture().fixture)

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test('the adapter declares which optional capabilities it has', () => {
  expect(createClaudeCodeHarness().capabilities).toEqual(CLAUDE_CODE_CAPABILITIES)
  expect(CLAUDE_CODE_CAPABILITIES).toEqual({ resume: true, permissionAsks: true, partialMessages: true, cost: true })
})

test('every launch carries its role in its environment and the first prompt as its first message', async () => {
  const { fixture, scriptPath, dir } = makeFixture()
  dirs.push(dir)
  await fixture.play('builder', [[{ end: { costUsd: 0 } }]])
  const session = await fixture.harness.start({ role: 'builder', cwd: fixture.cwd, prompt: 'build it', resume: 'old-session' }, fixture.runner)
  for await (const event of session.events()) if (event.type === 'end') break
  await session.stop()
  const [launch, message] = readRecords(scriptPath)
  expect(launch).toMatchObject({ kind: 'launch', role: 'builder', launch: 1 })
  expect(launch?.args).toContain('--resume')
  expect(launch?.args).toContain('old-session')
  expect(message).toMatchObject({ kind: 'message', text: 'build it' })
})

test('a launch that fails at once ends its turn with the reason from the agent', async () => {
  const { fixture, dir } = makeFixture()
  dirs.push(dir)
  // No script file exists, so the fake exits at once.
  const session = await fixture.harness.start({ role: 'builder', cwd: fixture.cwd, prompt: 'x' }, fixture.runner)
  const events = []
  for await (const event of session.events()) events.push(event)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({ type: 'end', ok: false })
  expect((events[0] as { error: string }).error).toContain('exited with code')
})

test('a launch with an empty prompt sends no message and waits for the first one', async () => {
  const { fixture, scriptPath, dir } = makeFixture()
  dirs.push(dir)
  await fixture.play('chat', [[{ text: 'hello' }, { end: { costUsd: 0 } }]])
  const session = await fixture.harness.start(
    { role: 'chat', cwd: fixture.cwd, prompt: '', model: 'claude-opus-5-5', effort: 'medium' },
    fixture.runner,
  )
  try {
    await Bun.sleep(300)
    expect(readRecords(scriptPath).filter((r) => r.kind === 'message')).toEqual([])
    const launch = readRecords(scriptPath).find((r) => r.kind === 'launch')
    expect(launch?.args).toContain('claude-opus-5-5')
    expect(launch?.args).toContain('medium')
  } finally {
    await session.stop()
  }
})
