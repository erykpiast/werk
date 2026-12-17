export const HEADER_KEYS = ['title', 'cites', 'blocked_by', 'stories', 'touches'] as const
export type HeaderKey = (typeof HEADER_KEYS)[number]

export const SECTIONS = ['What to build', 'Acceptance criteria', 'Checks'] as const
export type SectionName = (typeof SECTIONS)[number]

/** A line of the ticket and the field it sits in: a header key, or the heading of its section. */
export type Region = { field: string; text: string }

export type Parsed = {
  header: Partial<Record<HeaderKey, string>>
  sections: Partial<Record<SectionName, string[]>>
  regions: Region[]
  /** The shape problems: a missing or misplaced header line or heading. */
  problems: { field: string; message: string }[]
}

/** Splits a ticket into its header lines and sections, and reports what breaks the fixed shape (#plan-ticket-shape). */
export function parseTicket(text: string): Parsed {
  const lines = text.split(/\r?\n/)
  const firstHeading = lines.findIndex((line) => line.startsWith('## '))
  const headerEnd = firstHeading === -1 ? lines.length : firstHeading
  const parsed: Parsed = { header: {}, sections: {}, regions: [], problems: [] }

  let last = -1
  for (const key of HEADER_KEYS) {
    const index = lines.slice(0, headerEnd).findIndex((line) => line.startsWith(`${key}:`))
    if (index === -1) {
      parsed.problems.push({ field: key, message: `the header line "${key}:" is missing` })
      continue
    }
    if (index < last) parsed.problems.push({ field: key, message: `the header line "${key}:" is out of order` })
    last = Math.max(last, index)
    parsed.header[key] = (lines[index] as string).slice(key.length + 1).trim()
  }

  for (const line of lines.slice(0, headerEnd)) {
    if (line.trim() === '') continue
    const key = HEADER_KEYS.find((candidate) => line.startsWith(`${candidate}:`))
    parsed.regions.push({ field: key ?? 'header', text: line })
  }

  let lastHeading = -1
  for (const name of SECTIONS) {
    const index = lines.findIndex((line) => line.trim() === `## ${name}`)
    if (index === -1) {
      parsed.problems.push({ field: name, message: `the heading "## ${name}" is missing` })
      continue
    }
    if (index < lastHeading) parsed.problems.push({ field: name, message: `the heading "## ${name}" is out of order` })
    lastHeading = Math.max(lastHeading, index)
    const next = lines.findIndex((line, i) => i > index && line.startsWith('## '))
    parsed.sections[name] = lines.slice(index + 1, next === -1 ? lines.length : next)
  }

  let field = 'header'
  for (const line of lines.slice(headerEnd)) {
    if (line.startsWith('## ')) field = line.slice(3).trim()
    else if (line.trim() !== '') parsed.regions.push({ field, text: line })
  }
  return parsed
}

/** A comma-separated list of whole numbers, or undefined when an item is not one. An empty value is the empty list. */
export function parseNumbers(value: string): number[] | undefined {
  if (value.trim() === '') return []
  const items = value.split(',').map((item) => item.trim())
  return items.every((item) => /^\d+$/.test(item)) ? items.map(Number) : undefined
}

/** A comma-separated list of names, with no empty item. */
export function parseList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

/** A ticket's number: the leading digits of its file name, or undefined when there are none (#plan-ticket-shape). */
export function ticketNumber(fileName: string): number | undefined {
  const match = /^\d+/.exec(fileName)
  return match ? Number(match[0]) : undefined
}

/** The fields of a ticket that a place records on the board. Call it on a ticket that passed its own checks. */
export function ticketFields(text: string): { title: string; cites: string[]; blockedBy: number[]; touches: string[] } {
  const { header } = parseTicket(text)
  return {
    title: header.title ?? '',
    cites: parseList(header.cites ?? ''),
    blockedBy: parseNumbers(header.blocked_by ?? '') ?? [],
    touches: parseList(header.touches ?? ''),
  }
}

/** The text of the "What to build" section, trimmed. It is empty when the section is missing. */
export function whatToBuild(text: string): string {
  return (parseTicket(text).sections['What to build'] ?? []).join('\n').trim()
}

/** The acceptance criteria: one entry for each bullet of the section, without its bullet and its checkbox. */
export function acceptanceCriteria(text: string): string[] {
  return (parseTicket(text).sections['Acceptance criteria'] ?? []).flatMap((line) => {
    const match = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.+\S)\s*$/.exec(line)
    return match ? [match[1] as string] : []
  })
}
