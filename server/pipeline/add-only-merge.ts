// The add-only merge of one file. See #build-conflict-add-only.
// Pure: it takes the common base and the two sides and returns the merged text, or undefined when
// a side changed or removed a line of the base. The merge queue uses it too.

const linesOf = (text: string): string[] => (text === "" ? [] : text.split(/(?<=\n)/));

/**
 * Where each base line sits in a side, read left to right. Returns the lines the side added before
 * each base line (the last entry holds the lines added after the last one), or undefined when a
 * base line is missing or out of order.
 */
function additions(base: string[], side: string[]): string[][] | undefined {
  const gaps: string[][] = [[]];
  let at = 0;
  for (const line of base) {
    const found = side.indexOf(line, at);
    if (found === -1) return undefined;
    gaps[gaps.length - 1]?.push(...side.slice(at, found));
    gaps.push([]);
    at = found + 1;
  }
  gaps[gaps.length - 1]?.push(...side.slice(at));
  return gaps;
}

/** Keeps the base, then the lines each side added in every gap: ours first, theirs after. */
export function mergeAddOnly(base: string, ours: string, theirs: string): string | undefined {
  const baseLines = linesOf(base);
  const mine = additions(baseLines, linesOf(ours));
  const yours = additions(baseLines, linesOf(theirs));
  if (!mine || !yours) return undefined;
  const merged: string[] = [];
  for (let i = 0; i <= baseLines.length; i += 1) {
    const a = mine[i] ?? [];
    const b = yours[i] ?? [];
    merged.push(...a);
    // The same lines added on both sides are one addition.
    if (a.join("") !== b.join("")) merged.push(...b);
    const line = baseLines[i];
    if (line !== undefined) merged.push(line);
  }
  return merged.join("");
}
