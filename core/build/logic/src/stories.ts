/** The lines of a spec that hold the given story numbers. A story line starts with its number and a dot. A wrapped line stays with its story. */
export function storyLines(specText: string, numbers: number[]): string[] {
  const wanted = new Set(numbers)
  const found: string[] = []
  let open = false
  for (const line of specText.split(/\r?\n/)) {
    const match = /^\s*(\d+)\.\s/.exec(line)
    if (match) open = wanted.has(Number(match[1]))
    else if (line.trim() === '' || /^#{1,6}\s/.test(line)) open = false
    if (open) found.push(line.trim())
  }
  return found
}
