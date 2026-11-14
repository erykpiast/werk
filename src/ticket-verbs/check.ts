import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { specStories } from '../spec-text.ts'
import { checkTicketFiles, type CheckName } from '../ticket.ts'
import { flagStr, registerTicketSubverb, TicketExit } from '../ticket-subverbs.ts'

/** The part of a ticket file each check reads, for the `<field>` of a failure line. */
const FIELD: Record<CheckName, string> = {
  title: 'title',
  shape: 'header lines and sections',
  size: 'whole file',
  'what-to-build': 'What to build',
  acceptance: 'Acceptance criteria',
  'no-file-paths': 'whole file',
  'make-targets': 'Checks',
  touches: 'touches',
  'cards-cited': 'cites',
  stories: 'stories',
  blocked_by: 'blocked_by',
}
const SET = new Set<CheckName>(['cards-cited', 'stories', 'blocked_by'])

/** A check that cannot run exits 2, apart from a check that fails (#agents-cli-tickets). */
const cannotRun = (why: string) => new TicketExit(2, [], why)

// The ticket checks on a folder of ticket files, before or after they are on the board. The
// same functions run in a plan and a place, so a plan and a person get the same verdict
// (#agents-cli-tickets, #plan-ticket-checks).
registerTicketSubverb({
  name: 'check',
  summary: 'ticket check <folder> [--cards a,b] [--spec <file>]   run the ticket checks on a folder of ticket files',
  run: ({ args: [dir], flags }) => {
    if (!dir) throw cannotRun('ticket check needs a folder of ticket files')
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw cannotRun(`"${dir}" is not a folder`)
    const files = readdirSync(dir)
      .filter((f) => /^\d+\.md$/.test(f))
      .sort()
      .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }))
    if (files.length === 0) throw cannotRun(`no ticket files (NN.md) in ${dir}`)
    const cards = flagStr(flags, 'cards')
    const spec = flagStr(flags, 'spec')
    if (spec && !existsSync(spec)) throw cannotRun(`no spec file at ${spec}`)
    // A coverage check needs the thing it covers. Without --cards or --spec it does not run.
    const checks = checkTicketFiles(files, {
      cardIds: cards
        ? cards
            .split(',')
            .map((c) => c.trim().replace(/^#/, ''))
            .filter(Boolean)
        : [],
      stories: spec ? specStories(readFileSync(spec, 'utf8')) : [],
    }).filter((c) => (c.check !== 'cards-cited' || cards) && (c.check !== 'stories' || spec))
    const failed = checks.filter((c) => !c.ok)
    const lines = [
      ...failed.map((c) => `${SET.has(c.check) ? 'ticket set' : c.file}: ${c.check}: ${FIELD[c.check]}: ${c.detail}`),
      `${failed.length} failed of ${checks.length} checks in ${files.length} ticket file(s)`,
    ]
    if (failed.length) throw new TicketExit(1, lines)
    return lines
  },
})
