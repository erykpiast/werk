import { appendBoard } from '../board.ts'
import { NAMED_CAUSES, type NamedCause } from '../build-prompt.ts'
import { boardPathOf, findTicket, flagStr, needReason, readTicketBoard, registerTicketSubverb } from '../ticket-subverbs.ts'

// The builder names the cause of the failure before its pass as an event on the board, so the
// loop reads a fact and parses no text (#build-dispute-builder-names-cause-last). A false
// finding names the grader lines it disputes, a spec gap the question no card answers. The
// record never makes a pass free (#build-retry-cap).
registerTicketSubverb({
  name: 'cause',
  summary: `ticket cause <id> ${NAMED_CAUSES.join('|')} --reason "..." [--lines a,b] [--question "..."]   name the cause of the last failure`,
  run: ({ args: [id, named], flags, actor, paths }) => {
    const t = findTicket(readTicketBoard(paths), 'cause', id)
    const cause = NAMED_CAUSES.find((c) => c === named) as NamedCause | undefined
    if (!cause) throw new Error(`ticket cause takes one of ${NAMED_CAUSES.join(', ')}`)
    const reason = needReason(flags, 'cause')
    const lines = (flagStr(flags, 'lines') ?? '')
      .split(',')
      .map((l) => l.trim().replace(/^#/, ''))
      .filter(Boolean)
    const question = flagStr(flags, 'question')?.trim()
    if (cause === 'false-finding' && !lines.length)
      throw new Error('a false finding names the grader lines it disputes: --lines <card>,<card>')
    if (cause === 'spec-gap' && !question) throw new Error('a spec gap names the question no card answers: --question "..."')
    appendBoard(
      'ticket.cause',
      { id: t.id, cause, reason, ...(cause === 'false-finding' ? { lines } : {}), ...(cause === 'spec-gap' ? { question } : {}) },
      { actor, path: boardPathOf(paths) },
    )
    return [`${t.id}: the last failure's cause is ${cause}`]
  },
})
