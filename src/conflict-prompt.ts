/**
 * The text of the resolve session, and how the program reads what it left (#build-conflict-agent).
 * Pure: conflict.ts runs the session and git.
 */

/** The most characters of one side's commit messages the prompt holds. */
export const SIDE_MAX = 6000
/** The most characters of the session's answer that a failure keeps. */
export const WHY_MAX = 1200

export type ResolveCheck = { cmd: string; code: number; tail: string }

/** What the program found wrong with a merge the session said it settled. */
export type LeftOver = { unmerged?: string[]; markers?: string[]; install?: string; red?: ResolveCheck[] }

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}\n[cut]` : text)

/** A conflict marker git writes. The `=======` line is left out: plain text holds it too. */
export const hasMarkers = (content: string): boolean => /^(<{7}|\|{7}|>{7})( |\r?$)/m.test(content)

/** A manifest or lockfile: while one is in conflict, no install can run. */
export const isManifest = (path: string): boolean => /(^|\/)(package\.json|bun\.lock)$/.test(path)

export function resolvePrompt(o: {
  ticket: string
  title: string
  files: string[]
  /** The commit messages of the ticket's branch that the main line does not have. */
  ours: string
  /** The commit messages of the main line that the ticket's branch does not have. */
  theirs: string
  /** The static checks of the ticket. */
  checks: string[]
}): string {
  const side = (t: string) => clip(t.trim() || '(no commit message)', SIDE_MAX)
  return `Resolve a merge conflict. You run headless: no person can answer a question.

Git merged the main line into the branch of ticket ${o.ticket} in this folder and stopped. The merge is open. These files are in conflict:

${o.files.map((f) => `- ${f}`).join('\n')}

## This side (HEAD): ticket ${o.ticket}, "${o.title}"

${side(o.ours)}

## The other side (MERGE_HEAD): the work merged into the main line since

${side(o.theirs)}

## For each conflicted file

1. Read the file and find every conflict marker (\`<<<<<<<\`, \`=======\`, \`>>>>>>>\`).
2. Understand both sides. Use \`git log\`, \`git show\`, \`git blame\` and the code around the conflict.
3. Write the merged result. Combine both sides when both carry work.
4. Remove every marker, and stage the file with \`git add\`, or \`git rm\` for a file that must go.

## Rules

- Both sides are accepted work. Keep the behaviour and the tests of both. Never drop a side.
- If the two sides gave one name to two different things, rename one and update its callers.
- Never edit a lock file by hand. Take one side and run the package manager's install.
- Git can merge a file without a conflict and leave it wrong. Run the static checks and fix every error, in any file.
- Do not change what a test asserts to make it pass.
- If both behaviours cannot hold at the same time, stop, leave the markers, and say why.
- Do not commit: the program commits the merge. Do not run \`git merge --abort\`, \`git reset\` or \`git stash\`.

## Static checks

${o.checks.length ? o.checks.map((c) => `- \`${c}\``).join('\n') : 'This ticket has no static check.'}

Answer with a short report: what you decided in each file, or why you stopped.`
}

/** The findings in words, for the second try and for the failure. Empty when nothing is wrong. */
export function leftOverText(l: LeftOver): string {
  const list = (files: string[]) => files.map((f) => `- ${f}`).join('\n')
  return [
    l.unmerged?.length ? `These files are still unmerged:\n${list(l.unmerged)}` : '',
    l.markers?.length ? `These files still hold conflict markers:\n${list(l.markers)}` : '',
    l.install ? `The install of the merged tree failed:\n\`\`\`\n${l.install}\n\`\`\`` : '',
    ...(l.red ?? []).map((c) => `\`${c.cmd}\` is red (exit ${c.code}):\n\`\`\`\n${c.tail}\n\`\`\``),
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function retryPrompt(problem: string): string {
  return `The program checked the merge, and it is not done.

${problem}

Fix it, under the same rules. If both behaviours cannot hold at the same time, leave the markers and say why. Answer with a short report.`
}

/** Why the session did not settle the merge: what the program found, then what the session said. */
export function resolveWhy(problem: string, answer: string | undefined): string {
  const said = answer?.trim()
  return said ? `${problem}\n\nThe resolve session answered:\n${clip(said, WHY_MAX)}` : problem
}
