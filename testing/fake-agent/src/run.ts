import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { ROLE_ENV } from '@werk/harness-port'
import {
  askEvent,
  chatReplyFor,
  isInside,
  missingLaunchSettings,
  parseInputLine,
  parseScript,
  type ReplyChoice,
  replyFor,
  SCRIPT_ENV,
  type Step,
  toolResultEvent,
} from './script.ts'

export interface LaunchRecord {
  kind: 'launch' | 'message' | 'answer' | 'run'
  role: string
  launch: number
  at: string
  args?: string[]
  /** For a launch: the settings of werk that the agent started with. */
  env?: Record<string, string>
  /** For a run: the exit code of the command. */
  code?: number
  text?: string
  /** For an answer: the ask it settled, whether it allowed, and what came with it. */
  ask?: string
  allow?: boolean
  permissions?: unknown
}

export const recordPathFor = (scriptPath: string) => `${scriptPath}.launches.jsonl`

export function readRecords(scriptPath: string): LaunchRecord[] {
  const path = recordPathFor(scriptPath)
  if (!existsSync(path)) return []
  const lines = readFileSync(path, 'utf8').split('\n')
  // The last piece is empty when the file ends in a newline. Otherwise a launch is still writing it, and a half line is not a record yet.
  lines.pop()
  return lines.filter(Boolean).map((line) => JSON.parse(line) as LaunchRecord)
}

export interface FakeIo {
  env: Record<string, string | undefined>
  args: string[]
  cwd: string
  /** The agent's input, one line at a time. */
  lines: AsyncIterator<string>
  out: (line: string) => Promise<void>
  err: (text: string) => void
}

class Fail extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
  }
}

/** The nearest part of a path that exists, resolved through links. */
function realNearest(path: string): string {
  let current = path
  while (!existsSync(current)) current = dirname(current)
  return realpathSync(current)
}

/** The file an edit writes. A path that leaves the starting folder, also through a link, fails the launch. */
function editTarget(cwd: string, path: string): string {
  const target = resolve(cwd, path)
  const outside = () => new Fail(`fake agent: edit ${path} leaves the starting folder`, 4)
  let resolved: string
  if (lstatSafe(target)?.isSymbolicLink()) {
    try {
      resolved = realpathSync(target)
    } catch {
      throw outside()
    }
  } else resolved = realNearest(target)
  if (!isInside(realpathSync(cwd), resolved)) throw outside()
  return target
}

function lstatSafe(path: string) {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}

/** The agent's input with a buffer, so that a pause can watch for an interrupt without losing a message that arrives meanwhile. */
function bufferedInput(source: AsyncIterator<string>) {
  const queue: IteratorResult<string>[] = []
  let reading: Promise<void> | undefined
  const fill = () => {
    reading ??= source.next().then((result) => {
      queue.push(result)
      reading = undefined
    })
    return reading
  }
  return {
    async next(): Promise<IteratorResult<string>> {
      if (queue.length === 0) await fill()
      return queue.shift() as IteratorResult<string>
    },
    /** Pauses for a time. It answers true when an interrupt came before the time was up, and the interrupt is used up. */
    async pause(ms: number): Promise<boolean> {
      const end = Date.now() + ms
      for (;;) {
        const index = queue.findIndex((item) => !item.done && parseInputLine(item.value).kind === 'interrupt')
        if (index >= 0) {
          queue.splice(index, 1)
          return true
        }
        const left = end - Date.now()
        if (left <= 0) return false
        // A closed input has nothing more to say: the rest of the pause is plain sleep.
        if (queue.some((item) => item.done)) {
          await Bun.sleep(left)
          return false
        }
        await Promise.race([Bun.sleep(left), fill()])
      }
    },
  }
}

/** Plays the agent for one launch. Returns the exit code. */
export async function runFake(io: FakeIo): Promise<number> {
  const role = io.env[ROLE_ENV] ?? ''
  const problem = missingLaunchSettings(io.env, ROLE_ENV)
  if (problem) {
    io.err(`${problem}\n`)
    return 2
  }
  const scriptPath = io.env[SCRIPT_ENV] as string
  try {
    return await play(io, scriptPath, role)
  } catch (error) {
    if (error instanceof Fail) {
      io.err(`${error.message}\n`)
      return error.code
    }
    throw error
  }
}

/** The number of this launch among the launches of its role. A folder made for each number gives it to one launch only, so agents that start together never share a reply. */
function claimLaunch(scriptPath: string, role: string): number {
  const claims = `${scriptPath}.claims`
  mkdirSync(claims, { recursive: true })
  for (let number = 1; ; number++) {
    try {
      mkdirSync(`${claims}/${role}-${number}`)
      return number
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

async function play(io: FakeIo, scriptPath: string, role: string): Promise<number> {
  let script: ReturnType<typeof parseScript>
  try {
    script = parseScript(readFileSync(scriptPath, 'utf8'))
  } catch (error) {
    throw new Fail(`fake agent: cannot read the script ${scriptPath}: ${(error as Error).message}`, 2)
  }
  const input = bufferedInput(io.lines)
  const record = (entry: Omit<LaunchRecord, 'at'>) =>
    appendFileSync(recordPathFor(scriptPath), `${JSON.stringify({ ...entry, at: new Date().toISOString() })}\n`)

  const launch = claimLaunch(scriptPath, role)
  record({
    kind: 'launch',
    role,
    launch,
    args: io.args,
    env: Object.fromEntries(
      Object.entries(io.env).filter((entry): entry is [string, string] => entry[0].startsWith('WERK_') && entry[1] !== undefined),
    ),
  })
  const open = new Set<string>()
  const isChat = role === 'chat'

  const settle = async (id: string, allow: boolean, message?: string, permissions?: unknown, answered = true) => {
    if (!open.delete(id)) return
    if (answered)
      record({
        kind: 'answer',
        role,
        launch,
        ask: id,
        allow,
        ...(message === undefined ? {} : { text: message }),
        ...(permissions === undefined ? {} : { permissions }),
      })
    await io.out(JSON.stringify(toolResultEvent(id, !allow, message)))
  }
  const denyAll = async () => {
    for (const id of [...open]) await settle(id, false, undefined, undefined, false)
  }

  const playReply = async (choice: ReplyChoice): Promise<number | undefined> => {
    if ('error' in choice) throw new Fail(choice.error, 3)
    // Check every edit before any step plays, so a bad edit writes nothing.
    for (const step of choice.reply) if ('edit' in step) editTarget(io.cwd, step.edit.path)
    for (const step of choice.reply as Step[]) {
      if ('event' in step) await io.out(JSON.stringify(step.event))
      else if ('edit' in step) {
        const target = editTarget(io.cwd, step.edit.path)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, step.edit.content)
      } else if ('ask' in step) {
        open.add(step.ask.id)
        await io.out(JSON.stringify(askEvent(step.ask)))
      } else if ('await' in step) {
        while (open.has(step.await)) {
          const next = await input.next()
          if (next.done) break
          const line = parseInputLine(next.value)
          if (line.kind === 'answer') await settle(line.id, line.allow, line.message, line.permissions)
        }
      } else if ('run' in step) {
        const done = Bun.spawnSync(['sh', '-c', step.run], {
          cwd: io.cwd,
          env: io.env as Record<string, string>,
          stdin: 'ignore',
          stdout: 'pipe',
          stderr: 'pipe',
        })
        record({ kind: 'run', role, launch, code: done.exitCode, text: `${done.stdout.toString()}${done.stderr.toString()}` })
      } else if ('stderr' in step) io.err(`${step.stderr}\n`)
      else if ('wait' in step) {
        // An interrupt ends the reply: the turn closes with an error result, as the agent program's own does.
        if (await input.pause(step.wait)) {
          await io.out(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'the turn was interrupted' }))
          return undefined
        }
      } else return step.crash
    }
    return undefined
  }

  // Reads input until a message arrives. Answers that come before it settle their asks.
  const nextMessage = async (): Promise<string | undefined> => {
    for (;;) {
      const next = await input.next()
      if (next.done) return undefined
      const line = parseInputLine(next.value)
      if (line.kind === 'answer') await settle(line.id, line.allow, line.message, line.permissions)
      else if (line.kind === 'message') return line.text
    }
  }

  let exit = 0
  if (isChat) {
    for (let text = await nextMessage(); text !== undefined; text = await nextMessage()) {
      record({ kind: 'message', role, launch, text })
      // A chat reply is counted by message across launches, so a restarted agent plays the next reply.
      const choice = chatReplyFor(script, role, readRecords(scriptPath).filter((r) => r.kind === 'message' && r.role === role).length)
      if ('reply' in choice) exit = choice.exit
      const crashed = await playReply(choice)
      if (crashed !== undefined) return crashed
    }
    await denyAll()
    return exit
  }

  const text = await nextMessage()
  if (text === undefined) throw new Fail('fake agent: the input closed before a message came', 5)
  record({ kind: 'message', role, launch, text })
  const choice = replyFor(script, role, launch)
  const crashed = await playReply(choice)
  if (crashed !== undefined) return crashed
  // An ask still open settles from the input; a closed input denies it.
  while (open.size > 0) {
    const next = await input.next()
    if (next.done) break
    const line = parseInputLine(next.value)
    if (line.kind === 'answer') await settle(line.id, line.allow, line.message, line.permissions)
  }
  await denyAll()
  return 'reply' in choice ? choice.exit : 0
}
