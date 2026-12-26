import { join } from 'node:path'
import { psProbe } from '../overseer.ts'
import { readPipeline } from '../pipeline.ts'
import {
  addToSet,
  compareReplays,
  dropFromSet,
  MIN_ATTEMPTS,
  parseVariant,
  renderComparison,
  renderSet,
  setRefusal,
  settingsText,
  VARIANT_FLAGS,
} from '../replay.ts'
import { runReplay } from '../replay-run.ts'
import { readSet, readVariants, replayDir, saveVariant, ticketForSet, writeSet } from '../replay-set.ts'
import { targetFor } from '../target.ts'
import { registerVerb, type Flags } from '../verbs.ts'

const USAGE = [
  'replay add <ticket> [--archive <run-folder>] [--start <commit>]',
  'replay drop <ticket>',
  'replay list',
  `replay variant <name> ${VARIANT_FLAGS.map((f) => `[${f}]`).join(' ')}`,
  'replay variants',
  `replay run <variant> [--attempts n (at least ${MIN_ATTEMPTS})] [--tickets a,b]`,
  'replay compare <variant> <variant> [--replay id,id] [--json]',
]

const str = (flags: Flags, name: string) => (typeof flags[name] === 'string' ? (flags[name] as string) : undefined)
const list = (flags: Flags, name: string) =>
  (str(flags, name) ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

function repo(): string {
  const t = targetFor()
  if ('error' in t) throw new Error(t.error)
  return t.repo
}

/** `werk replay` (#ms-replay): the replay set, the variants, a replay run and the comparison. */
registerVerb({
  name: 'replay',
  summary:
    'replay add|drop|list|variant|variants|run|compare ..   compare pipeline variants on a fixed replay set of tickets; "werk replay" prints each form (#ms-replay)',
  run: async ({ positional, flags }) => {
    const [sub, ...args] = positional
    switch (sub) {
      case 'add': {
        const ticket = args[0] ?? fail('replay add needs <ticket>')
        const archive = str(flags, 'archive')
        const t = ticketForSet({ ticket, source: archive ? `archive/${archive}` : 'board', start: str(flags, 'start'), repo: repo() })
        const set = addToSet(readSet(), t)
        writeSet(set)
        return [
          `added ${t.ticket}, starting at ${t.start.slice(0, 10)}, ${Object.keys(t.steps).length} steps files`,
          ...renderSet(set).slice(0, 1),
        ]
      }
      case 'drop': {
        const set = dropFromSet(readSet(), args[0] ?? fail('replay drop needs <ticket>'))
        writeSet(set)
        return [`dropped ${args[0]}`, ...renderSet(set).slice(0, 1)]
      }
      case 'list':
        return renderSet(readSet())
      case 'variant': {
        const name = args[0] ?? fail('replay variant needs <name>')
        const { actor: _actor, ...rest } = flags
        const v = saveVariant(name, parseVariant(rest))
        return [`variant ${v.name}: ${settingsText(v.settings)}`]
      }
      case 'variants': {
        const all = Object.values(readVariants())
        return all.length ? all.map((v) => `  ${v.name}  ${settingsText(v.settings)}`) : ['No variants yet.']
      }
      case 'run': {
        const name = args[0] ?? fail('replay run needs <variant>')
        const variant = readVariants()[name] ?? fail(`no variant "${name}"; define it with replay variant ${name}`)
        const set = readSet()
        const refusal = setRefusal(set)
        if (refusal) fail(`${refusal}. Nothing started.`)
        const attempts = Number(str(flags, 'attempts') ?? MIN_ATTEMPTS)
        if (!Number.isInteger(attempts) || attempts < MIN_ATTEMPTS) fail(`--attempts needs a whole number of at least ${MIN_ATTEMPTS}`)
        const only = list(flags, 'tickets')
        const unknown = only.filter((t) => !set.tickets.some((x) => x.ticket === t))
        if (unknown.length) fail(`not in the replay set: ${unknown.join(', ')}`)
        const tickets = only.length ? set.tickets.filter((t) => only.includes(t.ticket)) : set.tickets
        const replay = `${name}-${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}`
        const stop = new AbortController()
        process.on('SIGTERM', () => stop.abort())
        process.on('SIGINT', () => stop.abort())
        console.error(
          `replay ${replay}: ${tickets.length} tickets, ${attempts} attempts each, variant ${name} (${settingsText(variant.settings)})`,
        )
        const out = await runReplay({
          replay,
          variant,
          tickets,
          attempts,
          repo: repo(),
          dir: join(replayDir(), 'runs', replay),
          signal: stop.signal,
          probe: psProbe,
          onAttempt: (r) =>
            console.error(
              `  ${r.ticket} #${r.attempt}: ${r.result}, ${r.passes} passes, $${r.costUsd.toFixed(2)}, ${r.fails} fails, ${r.escapes ? `${r.escapes.heldout} escapes` : 'held-out not run'}`,
            ),
        })
        return [`replay ${replay}: ${out.length} attempts recorded in the pipeline log${stop.signal.aborted ? ' (stopped)' : ''}`]
      }
      case 'compare': {
        const [a, b] = args
        if (!a || !b) fail('replay compare needs two variants')
        const c = compareReplays(readPipeline(), a, b, { replays: list(flags, 'replay') })
        return flags.json ? [JSON.stringify(c, null, 2)] : renderComparison(c)
      }
      default:
        fail(`replay takes one of:\n${USAGE.map((u) => `  werk ${u}`).join('\n')}`)
    }
  },
})

function fail(message: string): never {
  throw new Error(message)
}
