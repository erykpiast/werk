/** The story numbers of a spec: the numbered lines of its user stories section, or of the whole spec when it has no such section (#plan-stage). */
export function specStories(text: string): number[] {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => /^#{1,6}\s+user stories\s*$/i.test(line.trim()))
  let section = lines
  if (start !== -1) {
    const end = lines.findIndex((line, i) => i > start && /^#{1,6}\s/.test(line))
    section = lines.slice(start + 1, end === -1 ? lines.length : end)
  }
  const numbers = section.flatMap((line) => {
    const match = /^\s*(\d+)\.\s/.exec(line)
    return match ? Number(match[1]) : []
  })
  return [...new Set(numbers)].sort((a, b) => a - b)
}
