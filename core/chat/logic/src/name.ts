/** Why a conversation name is refused, or undefined when it is fit to name a file in the chat folder (#chat-log). */
export function nameProblem(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === '') return 'a conversation name must be text'
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return `the conversation name "${name}" may hold only letters, digits, dots, dashes and underscores`
  if (name.startsWith('.')) return `the conversation name "${name}" must not start with a dot`
  if (name.includes('..')) return `the conversation name "${name}" must not hold two dots in a row`
  return undefined
}

/** Why a turn name is refused, or undefined when it is short and plain, because it goes into every event and into the page (#chat-turns). */
export function turnNameProblem(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === '') return 'a turn name must be text'
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) return `the turn name "${name.slice(0, 40)}" must be 1 to 40 letters, digits, dashes or underscores`
  return undefined
}
