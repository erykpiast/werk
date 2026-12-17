import { parseTicket } from '@werk/tickets'

/** The make targets of the five production checks: unit tests, coverage, typecheck, lint and end to end (#pipe-rubric-checks). */
export const PRODUCTION_CHECKS = ['test', 'test-coverage', 'typecheck', 'lint', 'e2e'] as const

const CHECK_LINE = /^- `make ([A-Za-z0-9][A-Za-z0-9_-]*)`$/

/** The make targets a ticket lists under its checks, or the five production checks when it lists none. */
export function ticketChecks(ticketText: string): string[] {
  const listed = (parseTicket(ticketText).sections.Checks ?? []).flatMap((line) => {
    const match = CHECK_LINE.exec(line.trim())
    return match ? [match[1] as string] : []
  })
  return listed.length > 0 ? listed : [...PRODUCTION_CHECKS]
}
