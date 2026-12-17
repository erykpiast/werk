import {
  type AnswerOptions,
  type Harness,
  type HarnessCapabilities,
  type HarnessEvent,
  type HarnessSession,
  ROLE_ENV,
  type StartOptions,
} from '@werk/harness-port'
import type { Runner, RunnerProcess } from '@werk/runner-port'
import { answerLine, claudeArgs, interruptLine, newParseContext, parseLine, sessionPermissions, splitLines, userMessageLine } from './parse.ts'

export { claudeArgs, userMessageLine }

export const CLAUDE_CODE_CAPABILITIES: HarnessCapabilities = { resume: true, permissionAsks: true, partialMessages: true, cost: true }

export interface ClaudeCodeOptions {
  /** The program to run. It is found on the program search list. */
  command?: string
}

export function createClaudeCodeHarness(adapterOptions: ClaudeCodeOptions = {}): Harness {
  const command = adapterOptions.command ?? 'claude'
  return {
    name: 'claude-code',
    capabilities: CLAUDE_CODE_CAPABILITIES,
    async start(options: StartOptions, runner: Runner): Promise<HarnessSession> {
      const base = options.env ?? Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined))
      const proc = await runner.start({ cmd: [command, ...claudeArgs(options)], cwd: options.cwd, env: { ...base, [ROLE_ENV]: options.role } })
      const session = createSession(proc)
      // An empty prompt starts an agent that waits for its first message, as a restart on a changed model does.
      if (options.prompt !== '') session.send(options.prompt)
      return session
    },
  }
}

function createSession(proc: RunnerProcess): HarnessSession {
  const asks = new Map<string, { input: unknown; permissions: unknown[] }>()
  // A turn is open from the moment a message goes in until its result comes out.
  let turnOpen = false
  let stopped = false
  let interrupts = 0
  const context = newParseContext()

  async function* events(): AsyncGenerator<HarnessEvent> {
    let pending = ''
    let stderr = ''
    for await (const chunk of proc.output()) {
      if (chunk.stream === 'stderr') {
        stderr = (stderr + chunk.text).slice(-2000)
        continue
      }
      const split = splitLines(pending, chunk.text)
      pending = split.rest
      for (const line of split.lines) {
        for (const event of parseLine(line, context)) {
          if (event.type === 'ask')
            asks.set(event.id, { input: event.input, permissions: sessionPermissions(event.rules ?? [], event.directories ?? []) })
          if (event.type === 'end') turnOpen = false
          yield event
        }
      }
    }
    const code = await proc.exited
    // The agent died with its turn open: the stream still says how the turn ended.
    if (turnOpen) {
      const how = stopped ? 'was stopped' : `exited with ${code === null ? 'a signal' : `code ${code}`}`
      yield {
        type: 'end',
        ok: false,
        costUsd: null,
        exited: true,
        // The agent's own error leads, so the first line names the cause (#chat-pane-dead).
        error: `${stderr ? `${stderr.trim()}\n` : ''}the agent ${how} before it ended its turn`,
      }
    }
  }

  return {
    events,
    send: (message) => {
      turnOpen = true
      proc.write(userMessageLine(message))
    },
    answer: (id, allow, options?: AnswerOptions) => {
      const ask = asks.get(id)
      asks.delete(id)
      proc.write(answerLine(id, allow, ask?.input, { ...options, permissions: ask?.permissions }))
    },
    interrupt: () => proc.write(interruptLine(`interrupt-${++interrupts}`)),
    async stop() {
      stopped = true
      await proc.stop()
    },
  }
}
