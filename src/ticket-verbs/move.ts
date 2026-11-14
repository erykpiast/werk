import { agentMove, appendBoard } from '../board.ts'
import { boardPathOf, findTicket, flagStr, readTicketBoard, registerTicketSubverb } from '../ticket-subverbs.ts'

// An agent moves a ticket only between blocked and ready, with a reason (#agents-cli-tickets).
registerTicketSubverb({
  name: 'move',
  summary: 'ticket move <id> blocked|ready --reason "..."   move a ticket between blocked and ready',
  run: ({ args: [id, to], flags, actor, paths }) => {
    const t = findTicket(readTicketBoard(paths), 'move', id)
    if (to !== 'blocked' && to !== 'ready') throw new Error('ticket move takes blocked or ready')
    const reason = flagStr(flags, 'reason')
    const ok = agentMove(t, to, reason)
    if (!ok.ok) throw new Error(ok.why)
    appendBoard('ticket.moved', { id: t.id, to, reason: reason!.trim() }, { actor, path: boardPathOf(paths) })
    return [`${t.id} is in ${to}`]
  },
})
