// Gives the ticket files of a folder new numbers, so a restart never writes onto an archived ticket id.
// See #plan-extend: a plan over a subtree whose earlier tickets are archived numbers after the highest number.
import { ticketNumber } from "./parse";

export type TicketFile = { name: string; text: string };

/**
 * The files that move to new numbers. A file whose number is in `keep` stays as it is. Every other
 * numbered file takes the next number after `after`, in the order of its old number, and each
 * blocked_by number that names a moved file follows it. A file name keeps the width of its digits.
 */
export function renumber(
  files: TicketFile[],
  keep: Set<number>,
  after: number,
): { from: string; file: TicketFile }[] {
  const moving = files
    .map((f) => ({ f, n: ticketNumber(f.name) }))
    .filter((x): x is { f: TicketFile; n: number } => x.n !== undefined && !keep.has(x.n))
    .sort((a, b) => a.n - b.n);
  // Each file takes its own number, also when two files share an old number. A blocker that names
  // a shared old number follows the first file of that number.
  const map = new Map<number, number>();
  moving.forEach((x, i) => {
    if (!map.has(x.n)) map.set(x.n, after + 1 + i);
  });
  return moving.map(({ f }, i) => {
    const digits = /^\d+/.exec(f.name)?.[0] ?? "";
    const name = String(after + 1 + i).padStart(digits.length, "0") + f.name.slice(digits.length);
    return { from: f.name, file: { name, text: followBlockers(f.text, map) } };
  });
}

/** The text with each blocked_by number that is a key of `map` replaced by its value. */
export function followBlockers(text: string, map: Map<number, number>): string {
  return text.replace(/^blocked_by:(.*)$/m, (_, list: string) => {
    const moved = list.replace(/\d+/g, (d) => String(map.get(Number(d)) ?? d));
    return `blocked_by:${moved}`;
  });
}
