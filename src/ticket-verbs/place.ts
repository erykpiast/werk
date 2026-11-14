import { dirname, join } from 'node:path'
import { isRunId } from '../board-text.ts'
import { boardPathOf, registerTicketSubverb, ticketsDirOf } from '../ticket-subverbs.ts'
import { placeTickets } from '../ticket-place.ts'

// A place puts a subtree's ticket folder on the board; a place of a subtree already on the
// board is a replan (#build-place-tickets).
registerTicketSubverb({
  name: 'place',
  summary: "ticket place <subtree-id>   put a subtree's ticket folder on the board",
  run: ({ args: [id], paths }) => {
    const subtree =
      id?.replace(/^#/, '') ??
      (() => {
        throw new Error('ticket place needs a subtree id')
      })()
    if (!isRunId(subtree)) throw new Error(`not a subtree id: ${JSON.stringify(subtree)} (a plain name, no slash, no leading dot)`)
    if (!paths.graph) throw new Error('ticket place needs the map')
    const g = paths.graph()
    if (!g.nodes.has(subtree)) throw new Error(`no card with the id "${subtree}"`)
    const ticketsDir = ticketsDirOf(paths)
    const placed = placeTickets(g, subtree, {
      boardPath: boardPathOf(paths),
      ticketsDir,
      specsDir: join(dirname(ticketsDir), 'specs'),
      logPath: paths.log,
      cwd: paths.cwd,
    })
    const failed = placed.checks.filter((c) => !c.ok)
    const lines = [
      `placed ${placed.planned.length} of ${placed.tickets.length} ticket(s) of ${subtree}`,
      ...failed.map((c) => `  ${c.file}: ${c.check}: ${c.detail}`),
    ]
    // A failed check is a refusal that wrote what it could: the lines say what, the exit code
    // says the set is not whole (#plan-ticket-checks).
    if (failed.length) throw new Error(lines.join('\n'))
    return lines
  },
})
