// The quote matcher: finds words that occur exactly once among the spoken messages of a chat log.
// See #map-excerpt-unique and #map-excerpt-pointer. It reads no file; the caller hands it the lines.

/** One line of a chat log, with its position. A field the stored line lacks is an empty string. */
export type QuoteLine = {
  n: number;
  /** True only for a spoken line: the person's words or text the agent wrote. */
  spoken: boolean;
  speaker: string;
  at: string;
  session: string;
  text: string;
};

export type Found =
  | {
      ok: true;
      n: number;
      start: number;
      end: number;
      speaker: string;
      at: string;
      session: string;
    }
  | { ok: false; reason: string };

/** Every character position where the words start in the text, overlapping starts included. */
export function starts(text: string, words: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) found.push(at);
  return found;
}

/** The one place where the words occur in the spoken lines, or the case that makes it refuse. */
export function findQuote(lines: QuoteLine[], words: string): Found {
  if (words === "") return { ok: false, reason: "the words are empty" };
  const hits = lines
    .filter((line) => line.spoken)
    .map((line) => ({ line, at: starts(line.text, words) }))
    .filter((hit) => hit.at.length > 0);
  const [first] = hits;
  if (first === undefined) return { ok: false, reason: "no exact match in a spoken message" };
  if (hits.length > 1) return { ok: false, reason: `a match in ${hits.length} messages` };
  if (first.at.length > 1) {
    return { ok: false, reason: `${first.at.length} matches in message ${first.line.n}` };
  }
  const { n, speaker, at, session } = first.line;
  if (speaker === "" || at === "" || session === "") {
    return {
      ok: false,
      reason: `message ${n} has no speaker, time or session, so it cannot hold a quote`,
    };
  }
  const start = first.at[0] as number;
  return { ok: true, n, start, end: start + words.length, speaker, at, session };
}
