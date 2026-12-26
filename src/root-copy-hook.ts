#!/usr/bin/env bun
/**
 * The PreToolUse hook that every pipeline agent session runs before a shell command.
 * See #agent-root-copy-hook.
 *
 * Claude Code writes the tool call as JSON on stdin. A command that copies the root folder gets
 * a deny decision on stdout, and the agent sees a failed tool call with the reason. Any other
 * command, and any input this hook cannot read, gets no output: the command runs.
 */
import { readFileSync } from 'node:fs'
import { rootCopyVerdict } from './root-copy-guard.ts'

/** The hook's stdout for one hook input, or an empty string to allow. */
export function hookOutput(input: string, env: Record<string, string | undefined>): string {
  let call: { tool_name?: unknown; tool_input?: { command?: unknown }; cwd?: unknown }
  try {
    call = JSON.parse(input)
  } catch {
    return ''
  }
  const command = call?.tool_input?.command
  if (call?.tool_name !== 'Bash' || typeof command !== 'string') return ''
  const v = rootCopyVerdict(command, { env, cwd: typeof call.cwd === 'string' ? call.cwd : undefined })
  if (!v.deny) return ''
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: v.reason },
  })
}

if (import.meta.main) {
  let out = ''
  try {
    out = hookOutput(readFileSync(0, 'utf8'), process.env)
  } catch {
    // A hook that fails must never stop a command: no output allows it.
  }
  if (out) process.stdout.write(out + '\n')
}
