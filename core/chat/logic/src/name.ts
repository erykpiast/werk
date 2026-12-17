/** Why a conversation name is refused, or undefined when it is fit to name a file in the chat folder (#chat-log). */
export function nameProblem(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === '') return 'a conversation name must be text'
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return `the conversation name "${name}" may hold only letters, digits, dots, dashes and underscores`
  if (name.startsWith('.')) return `the conversation name "${name}" must not start with a dot`
  if (name.includes('..')) return `the conversation name "${name}" must not hold two dots in a row`
  return undefined
}
