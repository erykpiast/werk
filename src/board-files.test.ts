import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readTicketText, ticketPath } from './board-files.ts'

const root = mkdtempSync(join(tmpdir(), 'werk-board-files-'))
const tickets = join(root, 'tickets')
mkdirSync(join(tickets, 'r'), { recursive: true })
writeFileSync(join(tickets, 'r', '01.md'), 'title: One\n\nx\n')
writeFileSync(join(tickets, 'r', 'notes.txt'), 'not a ticket')
// A folder beside tickets/: what a ticket id of "../outside/01" would have read.
mkdirSync(join(root, 'outside'))
writeFileSync(join(root, 'outside', '01.md'), 'title: Secret\n\nx\n')
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('ticketPath', () => {
  test('finds the file by the ticket id only when the id is "<run>/<number>"', () => {
    expect(ticketPath({ id: 'r/01', file: '' }, tickets, root)).toBe(join(tickets, 'r', '01.md'))
    expect(ticketPath({ id: '../outside/01', file: '' }, tickets, root)).toBeUndefined()
    expect(readTicketText({ id: 'r/01', file: '' }, tickets, root)?.title).toBe('One')
    expect(readTicketText({ id: '../outside/01', file: '' }, tickets, root)).toBeUndefined()
  })
})
