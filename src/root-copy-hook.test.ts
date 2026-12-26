import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { hookOutput } from './root-copy-hook.ts'
import { rootCopyHookArgs } from './prototype.ts'

// See #agent-root-copy-hook.
const call = (command: unknown, extra: object = {}) =>
  JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: '/tmp/w', ...extra })

describe('hookOutput', () => {
  test('a copy of the root folder gets a deny decision with the reason', () => {
    const out = JSON.parse(hookOutput(call('cp -R "$BASE/" dest'), {}))
    expect(out.hookSpecificOutput.hookEventName).toBe('PreToolUse')
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain('$BASE is empty')
  })

  test('the session environment fills the variable, so the copy runs', () => {
    expect(hookOutput(call('cp -R "$BASE/" dest'), { BASE: '/tmp/base' })).toBe('')
  })

  test('the cwd of the call is the folder a relative source is read from', () => {
    expect(hookOutput(call('cp -R . dest', { cwd: '/' }), {})).not.toBe('')
    expect(hookOutput(call('cp -R . dest'), {})).toBe('')
  })

  test('input it cannot read, another tool, or no command allows the call', () => {
    expect(hookOutput('not json', {})).toBe('')
    expect(hookOutput('null', {})).toBe('')
    expect(hookOutput(JSON.stringify({ tool_name: 'Read', tool_input: { command: 'cp -R / x' } }), {})).toBe('')
    expect(hookOutput(call(42), {})).toBe('')
  })
})

describe('the hook command that the runner passes', () => {
  const command = () => {
    const [flag, json] = rootCopyHookArgs()
    expect(flag).toBe('--settings')
    const s = JSON.parse(json)
    const [entry] = s.hooks.PreToolUse
    expect(entry.matcher).toBe('Bash')
    expect(entry.hooks[0].type).toBe('command')
    return entry.hooks[0].command as string
  }
  const run = (input: string, env: Record<string, string> = {}) =>
    spawnSync('/bin/sh', ['-c', command()], { input, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...env } })

  test('refuses a copy of the root folder in a real hook process', () => {
    const r = run(call('rsync -a "$BASE/" dest'))
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  test('allows any other command with no output', () => {
    const r = run(call('cp -R "$BASE/" dest'), { BASE: '/tmp/b' })
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
  })

  test('allows the call when its input is broken', () => {
    const r = run('{')
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
  })
})
