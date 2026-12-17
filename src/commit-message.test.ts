// The commit messages of a build (#build-commits, #build-commits-loop). A wrong message still
// commits, and the history reads wrong with no error, so this is pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { commitsSection, leftoverMessage, porcelainPaths, ticketMergeMessage, ticketTrailer, tipInMessage } from './commit-message.ts'

describe('the builder is told how to commit (#build-commits)', () => {
  test('the section asks for Conventional Commits, a reason in the body, and the ticket trailer', () => {
    const s = commitsSection('v0/66')
    expect(s).toContain('Conventional Commits')
    expect(s).toContain('<type>(<scope>): ')
    expect(s).toContain('feat, fix, refactor')
    expect(s).toContain('Werk-Ticket: v0/66')
    expect(s).toContain("unless the project's build rules name another convention")
  })
})

describe('the commits the loop makes (#build-commits-loop)', () => {
  test('left-over files are a chore commit that says how the pass ended and lists the files', () => {
    const m = leftoverMessage('v0/66', 2, 'timeout', ['src/a.ts', 'src/b.ts'])
    const [subject, , why, , ...rest] = m.split('\n')
    expect(subject).toBe('chore: keep the files pass 2 of v0/66 left uncommitted')
    expect(why).toContain('time limit')
    expect(rest).toEqual(['- src/a.ts', '- src/b.ts', '', 'Werk-Ticket: v0/66'])
  })

  test('each way a pass ends has its own words', () => {
    const ends = ['ok', 'error', 'timeout', 'silence', 'offline', 'looping'] as const
    const bodies = new Set(ends.map((e) => leftoverMessage('t', 1, e, ['x']).split('\n')[2]))
    expect(bodies.size).toBe(ends.length)
  })

  test("merges keep git's merge form, name the ticket, and end with its trailer", () => {
    expect(tipInMessage('v0/66')).toBe('Merge the main line into ticket v0/66\n\nWerk-Ticket: v0/66')
    expect(tipInMessage('v0/66', 'A person sees the count')).toBe(
      'Merge the main line into ticket v0/66: A person sees the count\n\nWerk-Ticket: v0/66',
    )
    expect(ticketMergeMessage('v0/66', 'A person sees the count')).toBe('Merge ticket v0/66: A person sees the count\n\nWerk-Ticket: v0/66')
    expect(ticketMergeMessage('v0/66')).toBe('Merge ticket v0/66\n\nWerk-Ticket: v0/66')
    expect(ticketTrailer('a/1')).toBe('Werk-Ticket: a/1')
  })
})

describe('porcelainPaths', () => {
  test('reads each path, a rename by its new path and a quoted path without its quotes', () => {
    expect(porcelainPaths('M  src/a.ts\nA  new file.txt\nR  old.ts -> new.ts\nA  "sp ace.ts"\n')).toEqual([
      'src/a.ts',
      'new file.txt',
      'new.ts',
      'sp ace.ts',
    ])
    expect(porcelainPaths('')).toEqual([])
  })
})
