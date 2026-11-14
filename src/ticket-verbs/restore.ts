import { appendBoard } from '../board.ts'
import { boardPathOf, findTicket, needReason, readTicketBoard, registerTicketSubverb } from '../ticket-subverbs.ts'

// A restore puts an archived ticket back in the column it left, with a reason on the event
// (#agents-cli-tickets). The number after the slash is enough when one archived ticket fits.
registerTicketSubverb({
  name: 'restore',
  summary: 'ticket restore <id> --reason "..."   put an archived ticket back in its column',
  run: ({ args: [id], flags, actor, paths }) => {
    const t = findTicket(readTicketBoard(paths), 'restore', id, true)
    if (!t.archived) throw new Error(`${t.id} is not archived`)
    const reason = needReason(flags, 'restore')
    appendBoard('ticket.restored', { id: t.id, reason }, { actor, path: boardPathOf(paths) })
    return [`${t.id} is in ${t.column}`]
  },
})
