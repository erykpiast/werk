// The pure judgement of the subagent link check. See #how-cc-subagents.

export type Entry = { kind: "missing" } | { kind: "file" } | { kind: "link"; resolved: string };

/** Returns one problem per shipped subagent whose entry is missing, a plain file, or a link elsewhere. */
export function judgeLinks(
  shipped: Record<string, string>,
  entries: Record<string, Entry>,
): string[] {
  const problems: string[] = [];
  for (const [name, path] of Object.entries(shipped)) {
    const entry = entries[name] ?? { kind: "missing" };
    if (entry.kind === "missing") problems.push(`subagent ${name}: no entry; link it to ${path}`);
    else if (entry.kind === "file")
      problems.push(`subagent ${name}: entry is a plain file; replace it with a link to ${path}`);
    else if (entry.resolved !== path)
      problems.push(`subagent ${name}: link points to ${entry.resolved}, not ${path}`);
  }
  return problems;
}
