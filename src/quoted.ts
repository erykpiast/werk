/**
 * Quoted output in a ticket or a spec: a fenced block and a block quote. See #plan-ticket-checks.
 *
 * Quoted output is the words of a command, a test or a grader, and not of the writer. So the
 * ticket checks read past it: a path, a heading or a header line inside it is no fault of the
 * ticket. Pure.
 */

/** A line that opens or closes a fenced block: the fence, and what stands after it. */
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/
const fenceOf = (line: string) => FENCE.exec(line.trimEnd())

/** For each line, whether it quotes output. An opening fence with no closing fence quotes
 *  nothing, so one stray fence cannot switch the checks off for the rest of the text. */
export function quotedLines(lines: string[]): boolean[] {
  const out = lines.map((l) => /^\s*>/.test(l))
  for (let i = 0; i < lines.length; i++) {
    const open = fenceOf(lines[i])
    // Backticks after a backtick fence make it inline code, not a block.
    if (!open || (open[1][0] === '`' && open[2].includes('`'))) continue
    const close = lines.findIndex((l, j) => {
      if (j <= i) return false
      const c = fenceOf(l)
      return !!c && c[1][0] === open[1][0] && c[1].length >= open[1].length && !c[2]
    })
    if (close < 0) continue
    out.fill(true, i, close + 1)
    i = close
  }
  return out
}

/** The text with each quoted line emptied, so every other line keeps its number. */
export function unquoted(text: string): string {
  const lines = text.split('\n')
  const quoted = quotedLines(lines)
  return lines.map((l, i) => (quoted[i] ? '' : l)).join('\n')
}

/** The text as a fenced block that no line of the text can close. */
export function fenced(text: string): string {
  const inside = [...text.matchAll(/^\s*(`{3,})/gm)].map((m) => m[1].length)
  const fence = '`'.repeat(Math.max(2, ...inside) + 1)
  return `${fence}\n${text}\n${fence}`
}

/** The text as a block quote, each line behind `indent`. */
export function blockQuote(text: string, indent = ''): string {
  return text
    .split('\n')
    .map((l) => `${indent}> ${l}`)
    .join('\n')
}
