// Reads the story numbers of a spec: the numbered items under its user stories heading.
// See #plan-ticket-set-checks.

/** The story numbers of a spec, or undefined when it has no user stories heading. */
export function specStories(text: string): number[] | undefined {
  let inStories = false;
  let found = false;
  const numbers: number[] = [];
  for (const line of text.split("\n")) {
    const heading = /^#{1,6}\s+(.*?)\s*$/.exec(line);
    if (heading) {
      inStories = /user stories|stories/i.test(heading[1] ?? "");
      found ||= inStories;
      continue;
    }
    if (!inStories) continue;
    const item = /^\s*(\d+)[.)]\s/.exec(line);
    if (item) numbers.push(Number(item[1]));
  }
  return found ? numbers : undefined;
}

/** The lines of the numbered stories in `numbers`, in the order of the spec; a missing number gives no line. */
export function storyLines(text: string, numbers: number[]): string[] {
  let inStories = false;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const heading = /^#{1,6}\s+(.*?)\s*$/.exec(line);
    if (heading) {
      inStories = /user stories|stories/i.test(heading[1] ?? "");
      continue;
    }
    if (!inStories) continue;
    const item = /^\s*(\d+)[.)]\s/.exec(line);
    if (item && numbers.includes(Number(item[1]))) lines.push(line.trim());
  }
  return lines;
}
