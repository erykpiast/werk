// Prints the notes of the person and the agent, oldest first. See #agents-cli-convos.
import type { Note } from "../../map/fold";
import { aboutEarlierWords } from "../../map/thread";
import { Refused, register } from "../registry";

const DEFAULT_COUNT = 20;

function count(value: string | undefined, flag: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new Refused(`--${flag} is a whole number`);
  return Number(value);
}

export function formatNote(note: Note, earlier = false): string {
  return `${note.seq} #${note.id} ${note.by}: ${note.text}${earlier ? " (about earlier words)" : ""}`;
}

register({
  verb: "inbox",
  summary: "Print the notes after a log position, oldest first",
  flags: [
    { name: "since", kind: "text" },
    { name: "n", short: "n", kind: "text" },
  ],
  run(call, io, ctx) {
    const since = count(call.flags.since, "since", 0);
    const limit = count(call.flags.n, "n", DEFAULT_COUNT);
    const { map } = ctx.read();
    for (const note of map.notes.filter((n) => n.seq > since).slice(0, limit)) {
      io.out(formatNote(note, aboutEarlierWords(map, note)));
    }
    return 0;
  },
});
