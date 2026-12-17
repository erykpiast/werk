// The subagent link check (#how-cc-subagents). It compares the shipped subagent files with the folder of Claude Code subagents.

/** What the subagent folder holds under one shipped file's name. */
export type Entry = { kind: 'missing' } | { kind: 'file' } | { kind: 'link'; resolved: string | null }

export interface Shipped {
  /** The file name, such as test-scope.md. */
  file: string
  /** The shipped file's real path. */
  real: string
}

/** One line per shipped subagent that has no entry, whose entry is a plain file, or whose link points elsewhere. */
export function checkSubagentLinks(shipped: Shipped[], entryOf: (file: string) => Entry, folder: string): string[] {
  const problems: string[] = []
  for (const { file, real } of shipped) {
    const entry = entryOf(file)
    if (entry.kind === 'missing') problems.push(`${folder}/${file} is missing: link it to the shipped file with \`ln -s\``)
    else if (entry.kind === 'file') problems.push(`${folder}/${file} is a plain file: replace it with a link to the shipped file`)
    else if (entry.resolved !== real)
      problems.push(`${folder}/${file} links elsewhere (${entry.resolved ?? 'a missing target'}): it must link to ${real}`)
  }
  return problems
}
