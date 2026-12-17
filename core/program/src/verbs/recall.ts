import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { formatRecall, rawLines, type RecallLine, recallLines } from '@werk/chat'
import { connectCore } from '../connect.ts'
import { CliError, EXIT, UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

/** A flag that holds a whole number from `min`, or the fallback when the call left it out. */
function whole<T extends number | undefined>(value: string | boolean | string[] | undefined, name: string, fallback: T, min: number): number | T {
  if (value === undefined) return fallback
  const number = Number(value)
  if (typeof value !== 'string' || !Number.isInteger(number) || number < min) throw new UsageError(`--${name} is a whole number from ${min}`)
  return number
}

/** Claude Code's own transcript of a session: the first project folder under the home folder that holds a file for it. */
function rawTranscript(env: Record<string, string | undefined>, session: string): RecallLine[] {
  const projects = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME ?? homedir(), '.claude'), 'projects')
  if (existsSync(projects)) {
    for (const folder of readdirSync(projects)) {
      const file = join(projects, folder, `${session}.jsonl`)
      if (existsSync(file)) return rawLines(readFileSync(file, 'utf8'))
    }
  }
  throw new CliError(`no raw transcript of session ${session} on this machine`)
}

registerVerb({
  name: 'recall',
  summary: 'Print the messages of another conversation, by session, card, name or session prefix',
  usage: 'recall <card|session|name> [--grep <term> ...] [--context 2] [--tail 20] [--max-chars 2000] [--tools] [--thinking] [--raw]',
  flags: { grep: 'list', context: 'string', tail: 'string', 'max-chars': 'string', tools: 'boolean', thinking: 'boolean', raw: 'boolean' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const options = {
      grep: Array.isArray(ctx.flags.grep) ? ctx.flags.grep : [],
      context: whole(ctx.flags.context, 'context', 0, 0),
      tail: whole(ctx.flags.tail, 'tail', 20, 1),
      tools: ctx.flags.tools === true,
      thinking: ctx.flags.thinking === true,
    }
    const maxChars = whole(ctx.flags['max-chars'], 'max-chars', 2000, 1)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { convo, messages } = await call(baseUrl, 'chat.recall', { reference: ctx.args[0] as string })
    let lines: RecallLine[] = messages
    if (ctx.flags.raw === true) {
      if (convo.session === '') throw new CliError(`the conversation ${convo.name} names no session yet, so it has no raw transcript`)
      lines = rawTranscript(ctx.env, convo.session)
    }
    ctx.out(formatRecall(recallLines(lines, options), maxChars))
    return EXIT.ok
  },
})
