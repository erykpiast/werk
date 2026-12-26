import { columns, COLUMNS, type Ticket } from '../board.ts'
import { flagStr, readTicketBoard, registerTicketSubverb } from '../ticket-subverbs.ts'

function line(t: Ticket, tickets: Map<string, Ticket>): string {
  // The soft order, while it can still delay the ticket: it blocks nothing.
  const after = (t.after ?? []).filter((id) => t.column !== 'done' && tickets.get(id)?.column !== 'done')
  const marks = [
    t.live ? 'live' : '',
    t.passes > 1 ? `${t.passes - 1} retr${t.passes - 1 === 1 ? 'y' : 'ies'}` : '',
    t.openBlockers.length ? `blocked by ${t.openBlockers.join(', ')}` : '',
    after.length ? `after ${after.join(', ')}` : '',
    t.heldOutRed ? `held-out red${t.followUp ? ` → ${t.followUp}` : ''}` : '',
    t.archived ? 'archived' : '',
  ].filter(Boolean)
  return `  ${t.id.padEnd(24)} ${t.title}${marks.length ? `  [${marks.join('; ')}]` : ''}`
}

// Each column with its tickets in plan order, the archived tickets last, then each board log
// line that the fold set aside (#agents-cli-tickets, #pipe-ticket-moves).
registerTicketSubverb({
  name: 'list',
  summary: 'ticket list [--run <id>]   each column with its tickets, and the board log lines the fold set aside',
  run: ({ flags, paths }) => {
    const run = flagStr(flags, 'run')
    const b = readTicketBoard(paths)
    const cols = columns(b)
    const out: string[] = []
    for (const c of COLUMNS) {
      const ts = cols[c].filter((t) => !run || t.run === run)
      out.push(`${c} (${ts.length})`, ...ts.map((t) => line(t, b.tickets)))
    }
    const archived = [...b.tickets.values()].filter((t) => t.archived && (!run || t.run === run))
    if (archived.length) out.push(`archived (${archived.length})`, ...archived.map((t) => line(t, b.tickets)))
    const aside = b.setAside.filter((s) => !run || b.tickets.get(s.id)?.run === run || s.id.startsWith(`${run}/`))
    if (aside.length) out.push(`set aside (${aside.length})`, ...aside.map((s) => `  board line ${s.seq}: ${s.type} ${s.id}: ${s.why}`))
    return out
  },
})
