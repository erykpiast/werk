// The suggested next replies at the end of an agent message. See #chat-next-button and
// #chat-next-shapes.

const LABEL = /^\**\s*Next:\**\s*/;

/** A clause starts at the line, after a comma or a full stop, or after and, then, or, otherwise. */
const CLAUSE = String.raw`(?<=^|[,.]\s*|\b(?:and|then|or|otherwise)\s+)`;
const ASKING = new RegExp(String.raw`${CLAUSE}(?:say|reply|tell me|answer)(?:\s+with)?\s+`, "gi");
const PICKING = new RegExp(String.raw`${CLAUSE}(?:pick|choose)\s+(?:option\s+)?`, "gi");
const LATER_OR = /\bor\s+\**[“”"`]([^“”"`]+)[“”"`]\**/g;
const SCREEN_WORD = /\b(?:pick|choose|click)\b/i;

const QUOTED = /\**[“”"`]([^“”"`]+)[“”"`]\**/y;
const BARE = /(\d+|[A-Z])(?![\p{L}\p{N}])/uy;
const JOIN = /\s*,\s*(?:or\s+)?|\s+or\s+/y;

type Offer = { at: number; end: number; reply: string };

/** Reads a list of items from `from`, joined by commas and "or". Stops at the first non-item. */
function readList(text: string, from: number, items: RegExp[]): Offer[] {
  const found: Offer[] = [];
  let at = from;
  for (;;) {
    let hit: RegExpExecArray | null = null;
    for (const item of items) {
      item.lastIndex = at;
      hit = item.exec(text);
      if (hit) break;
    }
    if (!hit) return found;
    const reply = (hit[1] as string).trim();
    if (/[\p{L}\p{N}]/u.test(reply)) found.push({ at, end: hit.index + hit[0].length, reply });
    at = hit.index + hit[0].length;
    JOIN.lastIndex = at;
    const join = JOIN.exec(text);
    if (!join) return found;
    at += join[0].length;
  }
}

/**
 * Every reply that the last line of a message offers, in the order written: after an asking word,
 * a quoted phrase or a list of phrases, numbers and capital letters; after a later "or", a quoted
 * phrase; after pick or choose, two or more bare numbers or capital letters. Any other last line
 * offers nothing. A reply that occurs twice counts once.
 */
export function nextOffers(text: string): string[] {
  const last = text.trimEnd().split("\n").at(-1)?.trim() ?? "";
  const label = LABEL.exec(last);
  if (!label) return [];
  const line = last.slice(label[0].length);

  const offers: Offer[] = [];
  for (const asking of line.matchAll(ASKING)) {
    offers.push(...readList(line, asking.index + asking[0].length, [QUOTED, BARE]));
  }
  for (const picking of line.matchAll(PICKING)) {
    const list = readList(line, picking.index + picking[0].length, [BARE]);
    if (list.length >= 2) offers.push(...list);
  }
  if (offers.length > 0) {
    const first = Math.min(...offers.map((offer) => offer.at));
    for (const later of line.matchAll(LATER_OR)) {
      if (later.index < first || offers.some((o) => o.at <= later.index && later.index < o.end)) {
        continue;
      }
      const before = Math.max(0, ...offers.filter((o) => o.end <= later.index).map((o) => o.end));
      if (SCREEN_WORD.test(line.slice(before, later.index))) continue;
      const reply = (later[1] as string).trim();
      if (/[\p{L}\p{N}]/u.test(reply)) {
        offers.push({ at: later.index, end: later.index + later[0].length, reply });
      }
    }
  }
  const replies = offers.sort((a, b) => a.at - b.at).map((offer) => offer.reply);
  return [...new Set(replies)];
}
