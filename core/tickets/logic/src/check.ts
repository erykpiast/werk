import { checkOwn } from './own.ts'
import { ticketNumber } from './parse.ts'
import { checkBlockedBy, checkCardsCited, checkStoriesDelivered } from './set.ts'
import type { CheckInput, CheckResult, Failure, Ticket } from './types.ts'

/** The reason a call cannot run the checks, or undefined when the input is fit. A broken call never reads as a pass (#plan-ticket-checks). */
export function inputProblem(input: CheckInput): string | undefined {
  if (!Array.isArray(input.files)) return 'the ticket files are not a list'
  const names = new Set<string>()
  for (const file of input.files) {
    if (typeof file?.name !== 'string' || file.name === '') return 'a ticket file has no name'
    if (typeof file.text !== 'string') return `the ticket file ${file.name} has no text`
    if (names.has(file.name)) return `the ticket file ${file.name} is given twice`
    names.add(file.name)
  }
  if (input.cards !== undefined && !(Array.isArray(input.cards) && input.cards.every((card) => typeof card === 'string' && card !== ''))) {
    return 'the card list holds something that is not a card id'
  }
  if (input.spec !== undefined && !(Array.isArray(input.spec) && input.spec.every((story) => Number.isInteger(story) && story >= 0))) {
    return 'the spec stories are not whole numbers'
  }
  return undefined
}

/** One line per failure, as `<ticket file>: <check>: <field>: <message>`. */
export function formatFailure(failure: Failure): string {
  return `${failure.file}: ${failure.check}: ${failure.field}: ${failure.message}`
}

/**
 * Runs the own checks on every ticket file, then the set checks on the tickets that passed (#plan-ticket-checks, #plan-ticket-set-checks).
 * Without a spec the stories check is left out, and the result says so (#ui-board-ticket-check-no-spec).
 */
export function checkTickets(input: CheckInput): CheckResult {
  const problem = inputProblem(input)
  if (problem) return { status: 'broken', problem, lines: [`ticket check: could not run: ${problem}`] }

  const files = [...input.files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const archived = files.filter((file) => file.archived)
  const live = files.filter((file) => !file.archived)

  const failures: Failure[] = []
  const numbers = new Map<number, string[]>()
  for (const file of live) {
    const number = ticketNumber(file.name)
    if (number !== undefined) numbers.set(number, [...(numbers.get(number) ?? []), file.name])
  }
  const duplicated = (name: string) => {
    const number = ticketNumber(name)
    return number !== undefined && (numbers.get(number) as string[]).length > 1
  }

  const tickets: Ticket[] = []
  for (const file of live) {
    const number = ticketNumber(file.name)
    const own = checkOwn(file.name, file.text, number)
    failures.push(...own.failures)
    if (duplicated(file.name)) {
      const others = (numbers.get(number as number) as string[]).filter((name) => name !== file.name)
      failures.push({
        file: file.name,
        check: 'number',
        field: 'file name',
        message: `the ticket number ${number} is also the number of ${others.join(', ')}`,
        blocks: [],
      })
    } else if (own.ticket) {
      tickets.push(own.ticket)
    }
  }
  const passing = tickets.length

  const skipped: string[] = []
  const archivedNumbers = archived.flatMap((file) => ticketNumber(file.name) ?? [])
  failures.push(...checkCardsCited(tickets, input.cards ?? []))
  if (input.spec === undefined) skipped.push('stories-delivered')
  else failures.push(...checkStoriesDelivered(tickets, input.spec))
  failures.push(...checkBlockedBy(tickets, archivedNumbers))

  const lines = failures.map(formatFailure)
  const left = skipped.length > 0 ? ', stories check skipped: no spec' : ''
  const count =
    failures.length === 0
      ? `ticket check: ${passing} tickets pass${left}`
      : `ticket check: ${failures.length} failures, ${passing} tickets pass${left}`
  lines.push(count)
  return { status: failures.length === 0 ? 'pass' : 'fail', failures, passing: tickets.map((ticket) => ticket.file), skipped, lines }
}

/** The own checks of one ticket file, with no set check: the one-ticket form of a place runs only these (#build-place-tickets). */
export function checkOwnTicket(file: string, text: string): Failure[] {
  return checkOwn(file, text, ticketNumber(file)).failures
}
