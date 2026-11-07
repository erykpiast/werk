// The suggested next reply at the end of an agent message. See #chat-next-button.

const OFFER = /^\**\s*Next:\**\s*(?:say|reply)\s+["“”]([^"“”]+)["“”]/;

/**
 * The phrase of a last line `Next: say "<phrase>"` or `Next: reply "<phrase>"`, with straight or
 * curly quotes and optional bold. Text after the closing quote is ignored. Any other last line, or
 * a line with an empty phrase, offers nothing.
 */
export function nextOffer(text: string): string | undefined {
  const last = text.trimEnd().split("\n").at(-1) ?? "";
  const phrase = OFFER.exec(last.trim())?.[1]?.trim();
  return phrase === undefined || phrase === "" ? undefined : phrase;
}
