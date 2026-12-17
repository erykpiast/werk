import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checkTickets, specStories } from '@werk/tickets'
import { EXIT, UsageError } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'

/** A file that a call names, read or refused as a call that cannot run: its exit code is the usage one, apart from a failed check. */
function readText(path: string, what: string): string {
  try {
    if (!statSync(path).isFile()) throw new Error('not a file')
    return readFileSync(path, 'utf8')
  } catch {
    throw new UsageError(`ticket check: could not run: cannot read ${what} ${path}`)
  }
}

registerSubverb({
  name: 'check',
  summary: 'Check the ticket files of a folder, one line per failure',
  usage: 'check <folder> [--cards a,b] [--spec <file>]',
  flags: { cards: 'string', spec: 'string' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const folder = resolve(ctx.cwd, ctx.args[0] as string)
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new UsageError(`ticket check: could not run: no folder ${folder}`)
    const files = readdirSync(folder)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => ({ name, text: readText(join(folder, name), 'the ticket file') }))
    const cards =
      typeof ctx.flags.cards === 'string'
        ? ctx.flags.cards
            .split(',')
            .map((card) => card.trim().replace(/^#/, ''))
            .filter((card) => card !== '')
        : []
    const specFile = typeof ctx.flags.spec === 'string' ? readText(resolve(ctx.cwd, ctx.flags.spec), 'the spec') : undefined
    const spec = specFile === undefined ? undefined : specStories(specFile)
    if (spec?.length === 0) throw new UsageError('ticket check: could not run: the spec lists no numbered user story')

    const result = checkTickets({ files, cards, ...(spec ? { spec } : {}) })
    ctx.out(`${result.lines.join('\n')}\n`)
    if (result.status === 'broken') return EXIT.usage
    return result.status === 'pass' ? EXIT.ok : EXIT.failed
  },
})
