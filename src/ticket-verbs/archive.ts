import { appendBoard, canArchive } from '../board.ts'
import { boardPathOf, findTicket, needReason, readTicketBoard, registerTicketSubverb } from '../ticket-subverbs.ts'

// An archive keeps the ticket's column, and its reason goes on the event with the actor, so a
// person sees why the ticket left before restoring it (#agents-cli-tickets).
registerTicketSubverb({
  name: 'archive',
  summary: 'ticket archive <id> --reason "..."   take a ready, blocked or building ticket off the board',
  run: ({ args: [id], flags, actor, paths }) => {
    const t = findTicket(readTicketBoard(paths), 'archive', id)
    if (!canArchive(t))
      throw new Error(
        `${t.id} is in ${t.column}${t.archived ? ' and already archived' : ''}; only a ready, blocked or building ticket is archived`,
      )
    const reason = needReason(flags, 'archive')
    // #build-archive-ends: no signal. The builder loop of a building ticket reads the board and
    // ends its own build; the branch stays.
    appendBoard('ticket.archived', { id: t.id, reason }, { actor, path: boardPathOf(paths) })
    return [`${t.id} archived from ${t.column}`]
  },
})
