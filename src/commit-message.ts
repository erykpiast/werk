/**
 * The messages of the commits a build makes: what the builder is told to write (#build-commits),
 * and what the loop writes for the commits it makes itself (#build-commits-loop). Pure.
 */

/** The trailer that names the ticket in every commit of its build, the builder's and the loop's. */
export const TICKET_TRAILER = 'Werk-Ticket'

export const ticketTrailer = (ticket: string): string => `${TICKET_TRAILER}: ${ticket}`

/** The Conventional Commits types the builder picks from. */
export const COMMIT_TYPES = ['feat', 'fix', 'refactor', 'perf', 'test', 'docs', 'build', 'ci', 'chore'] as const

/** The section of the builder's prompt that says how it commits. */
export function commitsSection(ticket: string): string {
  return `## Commits

Commit each conceptual change yourself, as soon as it is whole, and leave nothing uncommitted when you finish. Write each message in the Conventional Commits form, unless the project's build rules name another convention:

    <type>(<scope>): <what changed, in the imperative, under 72 characters>

    <why the change was needed, and what a reader should look for. Do not repeat the code.>

    ${ticketTrailer(ticket)}

<type> is one of ${COMMIT_TYPES.join(', ')}. <scope> names the part of the product the change touches; leave it out, with its brackets, when no single part fits. The last line is required in every commit: it names the ticket.`
}

/** How a pass ended, in the words of the leftover commit's body. */
export type PassEnd = 'ok' | 'error' | 'timeout' | 'silence' | 'offline' | 'looping'

const END_WORDS: Record<PassEnd, string> = {
  ok: 'The builder ended without committing these files.',
  error: 'The builder session ended on an error before it committed these files.',
  timeout: 'The builder session reached its time limit before it committed these files.',
  silence: 'The overseer cancelled the silent builder session before it committed these files.',
  offline: 'The connection to the model provider was lost before the builder committed these files.',
  looping: 'The overseer stopped the looping builder session before it committed these files.',
}

/** #build-commits-loop: the message of the commit that keeps what a pass left uncommitted. */
export function leftoverMessage(ticket: string, pass: number, end: PassEnd, files: string[]): string {
  const list = files.map((f) => `- ${f}`).join('\n')
  return `chore: keep the files pass ${pass} of ${ticket} left uncommitted\n\n${END_WORDS[end]} The loop committed them as they stood, unreviewed.\n\n${list}\n\n${ticketTrailer(ticket)}`
}

/** #build-commits-loop: the main line's tip merged into a ticket's branch, named with its title. */
export function tipInMessage(ticket: string, title?: string): string {
  return `Merge the main line into ticket ${ticket}${title ? `: ${title}` : ''}\n\n${ticketTrailer(ticket)}`
}

/** #build-commits-loop: a ticket's branch merged into the main line, named with its title. */
export function ticketMergeMessage(ticket: string, title?: string): string {
  return `Merge ticket ${ticket}${title ? `: ${title}` : ''}\n\n${ticketTrailer(ticket)}`
}

/** The paths `git status --porcelain` lists, a rename by its new path. */
export function porcelainPaths(porcelain: string): string[] {
  return porcelain
    .split('\n')
    .filter((l) => l.length > 3)
    .map((l) =>
      l
        .slice(3)
        .split(' -> ')
        .at(-1)!
        .replace(/^"(.*)"$/, '$1'),
    )
}
