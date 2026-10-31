/**
 * At the end of a run, each decision an agent made becomes a proposed card on the map. See
 * #build-agent-decisions.
 *
 * During the run a decision lives on the board only, so it never changes the map that the run's
 * tickets were planned from (#build-map-pinned). When the run ends, the person reviews every
 * decision at once in the map: a proposed card for the chosen answer, under the card it refines,
 * with each answer not chosen as a rejected option. Accepting keeps it; discarding it is the
 * start of a rework.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { appendBoard } from './board.ts'
import type { Ticket } from './board.ts'
import { cardIdOf, cardTextOf } from './decisions.ts'
import { readEvents } from './log.ts'
import { fold } from './fold.ts'

const CLI_PATH = join(import.meta.dirname, 'cli.ts')

/** Propose a card for each decision of `tickets` that has none yet. Returns the card ids. */
export function cardDecisions(cwd: string, o: { logPath: string; boardPath: string; tickets: Ticket[] }): string[] {
  const made: string[] = []
  const cli = (args: string[]) => spawnSync(process.execPath, [CLI_PATH, ...args], { cwd, encoding: 'utf8', env: { ...process.env, WERK_LOG: o.logPath, WERK_BOARD: o.boardPath } })
  for (const t of o.tickets) {
    for (const d of t.decisions) {
      if (d.card) continue
      const g = fold(readEvents(o.logPath))
      const live = (id: string) => {
        const n = g.nodes.get(id)
        // A removed card is not in the nodes at all.
        return !!n && n.kind === 'card'
      }
      const parent = [...d.cards, ...(t.cites ? Object.keys(t.cites) : [])].find(live)
      const decision = { ...d, cards: parent ? [parent, ...d.cards.filter((c) => c !== parent)] : d.cards }
      const id = cardIdOf(decision, (x) => g.nodes.has(x))
      const text = cardTextOf(decision)
      const add = cli(['add', id, '--who', 'you', '--title', text.title, '--why', text.why || d.question, '--body', text.body, ...(parent ? ['--parent', parent] : [])])
      if (add.status !== 0) {
        console.error(`  decision ${t.id} ${d.decision} was not proposed: ${(add.stderr || add.stdout).trim().split('\n')[0]}`)
        continue
      }
      text.rejected.forEach((r, i) => {
        const opt = `${id}:opt${i}`
        if (cli(['add', opt, '--kind', 'option', '--title', r.title, '--why_not', r.whyNot]).status === 0) cli(['link', opt, id, '--type', 'alternative_to'])
      })
      appendBoard('ticket.decision.carded', { id: t.id, decision: d.decision, card: id }, { path: o.boardPath })
      made.push(id)
    }
  }
  return made
}
