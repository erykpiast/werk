import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ticketNumber } from '@werk/tickets'
import { planPaths } from './mapfolder.ts'

/** The subtree and the number of a ticket id `<subtree>/NN`. */
export function splitTicketId(id: string): { subtree: string; number: number } {
  const slash = id.lastIndexOf('/')
  return { subtree: id.slice(0, slash), number: Number(id.slice(slash + 1)) }
}

/** The ticket file of a board ticket, or undefined when the subtree's ticket folder holds none with that number. */
export function ticketFile(root: string, id: string): { name: string; text: string } | undefined {
  const { subtree, number } = splitTicketId(id)
  const folder = planPaths(root, subtree).tickets
  if (!existsSync(folder)) return undefined
  const name = readdirSync(folder)
    .filter((entry) => entry.endsWith('.md') && ticketNumber(entry) === number)
    .sort()[0]
  return name === undefined ? undefined : { name, text: readFileSync(join(folder, name), 'utf8') }
}

/** The numbers of the ticket files in a subtree's ticket folder. */
export function ticketNumbers(root: string, subtree: string): number[] {
  const folder = planPaths(root, subtree).tickets
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((entry) => (entry.endsWith('.md') ? (ticketNumber(entry) ?? []) : []))
}
