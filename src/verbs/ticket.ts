import { foldLog } from '../fold-time.ts'
import { ticketCommand, ticketUsage } from '../ticket-cli.ts'
import { loadTicketSubverbs, TicketExit } from '../ticket-subverbs.ts'
import { registerVerb } from '../verbs.ts'

// #build-ticket-subverbs: each board operation registers itself from src/ticket-verbs/.
await loadTicketSubverbs()

registerVerb({
  name: 'ticket',
  // The usage comes from the registered subverbs, so a new one changes no line here.
  get summary() {
    return ticketUsage()
  },
  run: ({ positional, flags, actor }) => {
    try {
      return ticketCommand(positional, flags, actor, { graph: () => foldLog('werk ticket') })
    } catch (err) {
      // A subverb that ends with its own exit code: the ticket check (#agents-cli-tickets).
      if (!(err instanceof TicketExit)) throw err
      if (err.message) console.error(`werk: ${err.message}`)
      process.exitCode = err.code
      return err.lines
    }
  },
})
