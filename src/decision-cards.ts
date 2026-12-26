/**
 * At the end of a run, each decision an agent made becomes a proposed card on the map. See
 * #build-agent-decisions and #build-decision-card.
 *
 * During the run a decision lives on the board only, so it never changes the map that the run's
 * tickets were planned from (#build-map-pinned). When the run ends, the person reviews every
 * decision at once in the map: a proposed card for the chosen answer, under the card it refines,
 * already decided — its basis, its rejected options and its review condition on record — so
 * accepting it is all the person must do. Discarding it is the start of a rework.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { appendBoard } from './board.ts'
import type { Ticket } from './board.ts'
import { becomesCard, cardIdOf, cardTextOf } from './decisions.ts'
import { readEvents } from './log.ts'
import { fold } from './fold.ts'

const CLI_PATH = join(import.meta.dirname, 'cli.ts')

/** Propose a decided card for each decision of `tickets` that has none yet, except a ruling on
 *  a dispute, which stays on the board. Returns the card ids. A card that cannot become decided is discarded, so none is left open; its decision
 *  stays uncarded and the next run end tries again. */
export function cardDecisions(cwd: string, o: { logPath: string; boardPath: string; tickets: Ticket[] }): string[] {
  const made: string[] = []
  const cli = (args: string[]) =>
    spawnSync(process.execPath, [CLI_PATH, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, WERK_LOG: o.logPath, WERK_BOARD: o.boardPath },
    })
  const said = (r: ReturnType<typeof cli>) => (r.stderr || r.stdout).trim().split('\n')[0]
  for (const t of o.tickets) {
    for (const d of t.decisions) {
      if (d.card || !becomesCard(d)) continue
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
      const add = cli([
        'add',
        id,
        '--who',
        'you',
        '--title',
        text.title,
        '--why',
        text.why || d.question,
        ...(text.body ? ['--body', text.body] : []),
        ...(parent ? ['--parent', parent] : []),
      ])
      if (add.status !== 0) {
        console.error(`  decision ${t.id} ${d.decision} was not proposed: ${said(add)}`)
        continue
      }
      const steps: Array<ReturnType<typeof cli>> = []
      const step = (args: string[]) => {
        const r = cli(args)
        steps.push(r)
        return r.status === 0
      }
      // The review condition is the kill criterion. An older record has none: the card is
      // revisited when the person next reads it.
      step(text.review ? ['kill', id, '--form', 'manual', '--text', text.review] : ['kill', id, '--form', 'revisit'])
      let options = 0
      text.rejected.forEach((r, i) => {
        const opt = `${id}:opt${i}`
        if (
          step(['add', opt, '--kind', 'option', '--title', r.title, '--why_not', r.whyNot]) &&
          step(['link', opt, id, '--type', 'alternative_to'])
        )
          options++
      })
      let basis = 0
      const cited = [...new Set(decision.cards.filter((c) => c !== parent && c !== id && live(c)))]
      for (const c of cited) {
        const why = d.basis?.[c]?.trim() || `The choice rests on this card, which the decision cites: ${g.nodes.get(c)?.title ?? c}.`
        if (step(['link', id, c, '--type', 'depends_on', '--why', why])) basis++
      }
      if (!basis)
        step([
          'edit',
          id,
          '--no-basis',
          parent ? 'The decision cites no card besides the one it refines.' : 'The decision cites no card on the map.',
        ])
      // #build-decision-card-builder-decision-only-one: the card carries the statement as its
      // maker wrote it. The conversion writes none of its own, so a record with no statement
      // cannot become decided and stays uncarded.
      if (!options && d.unchallenged) step(['edit', id, '--unchallenged', d.unchallenged])
      const decided = cli(['status', id, 'decided'])
      if (decided.status !== 0) {
        const why = [...steps, decided].filter((r) => r.status !== 0).map(said)
        cli(['discard', id])
        console.error(`  decision ${t.id} ${d.decision} was not proposed: its card could not become decided: ${why.join('; ')}`)
        continue
      }
      appendBoard('ticket.decision.carded', { id: t.id, decision: d.decision, card: id }, { path: o.boardPath })
      made.push(id)
    }
  }
  return made
}
