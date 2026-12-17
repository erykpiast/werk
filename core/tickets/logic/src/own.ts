import { nameReadsAsPath, namesPath } from './paths.ts'
import { parseList, parseNumbers, parseTicket } from './parse.ts'
import type { Failure, Ticket } from './types.ts'

export const MAX_LENGTH = 4000
const MAKE_TARGET = /^- `make [A-Za-z0-9][A-Za-z0-9_-]*`$/
const CRITERION = /^- \[[ xX]\] \S/

/** The own checks of one ticket: they read this file and nothing else (#plan-ticket-checks). A passing ticket comes back with the fields the set checks read. */
export function checkOwn(file: string, text: string, number: number | undefined): { failures: Failure[]; ticket?: Ticket } {
  const failures: Failure[] = []
  const fail = (check: string, field: string, message: string) => failures.push({ file, check, field, message, blocks: [] })

  const parsed = parseTicket(text)
  for (const problem of parsed.problems) fail('shape', problem.field, problem.message)

  if (text.length > MAX_LENGTH) fail('length', 'file', `the ticket has ${text.length} characters, and the most is ${MAX_LENGTH}`)

  const { header, sections } = parsed
  if (header.title !== undefined && header.title === '') fail('title', 'title', 'the title is empty')

  const cites = parseList(header.cites ?? '')
  const blockedBy = parseNumbers(header.blocked_by ?? '')
  if (header.blocked_by !== undefined && blockedBy === undefined)
    fail('blocked_by', 'blocked_by', `blocked_by must hold whole numbers: "${header.blocked_by}"`)
  const stories = parseNumbers(header.stories ?? '')
  if (header.stories !== undefined && stories === undefined) fail('stories', 'stories', `stories must hold whole numbers: "${header.stories}"`)
  for (const card of cites) {
    if (/\s/.test(card)) fail('cites', 'cites', `a card id holds no spaces: "${card}"`)
  }

  if (header.touches !== undefined) {
    const names = parseList(header.touches)
    if (names.length === 0) fail('touches', 'touches', 'touches names no module')
    for (const name of names) {
      if (nameReadsAsPath(name)) fail('touches', 'touches', `a module name must not read as a path: "${name}"`)
    }
  }

  const build = sections['What to build']
  if (build?.every((line) => line.trim() === '')) fail('what-to-build', 'What to build', 'the section holds no text')

  const criteria = sections['Acceptance criteria']
  if (criteria && !criteria.some((line) => CRITERION.test(line))) {
    fail('criteria', 'Acceptance criteria', 'the section holds no criterion of the form "- [ ] text"')
  }

  for (const line of sections.Checks ?? []) {
    if (line.trim() !== '' && !MAKE_TARGET.test(line.trim())) fail('checks', 'Checks', `a check must be a make target: "${line.trim()}"`)
  }

  for (const region of parsed.regions) {
    if (namesPath(region.text)) fail('paths', region.field, `a ticket names no file path: "${region.text.trim()}"`)
  }

  if (failures.length > 0 || blockedBy === undefined || stories === undefined || number === undefined) return { failures }
  return { failures, ticket: { file, number, cites, blockedBy, stories } }
}
