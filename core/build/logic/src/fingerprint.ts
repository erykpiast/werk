/** The ids of what was red on a pass: its check, test and grade-line ids, or the step when none names more (#build-failure-record). */
export function redIds(input: { step: string; ids?: string[]; lines?: string[] }): string[] {
  const ids = [...(input.ids ?? []), ...(input.lines ?? []).map((line) => `line:${line}`)]
  return ids.length > 0 ? [...new Set(ids)].sort() : [`step:${input.step}`]
}

/** The fingerprint of a failed pass: its code tree and its red ids. Two passes with the same fingerprint failed the same way on the same code (#build-no-progress). */
export const fingerprintOf = (tree: string, ids: string[]): string => `${tree}|${[...ids].sort().join(',')}`

/** The text that tells a pass it repeats an earlier one, in front of the last failure. */
export const REPEAT_WARNING =
  'This pass repeats an earlier pass: it ended on the same code and with the same failures. Take a different approach. Do not repeat what the earlier passes did.'

/** The last failure as the next pass reads it: a warning first when the failure repeats an earlier one. */
export const withRepeatWarning = (failure: string | undefined, repeat: number): string | undefined =>
  repeat === 1 ? `${REPEAT_WARNING}\n\n${failure ?? ''}`.trimEnd() : failure
