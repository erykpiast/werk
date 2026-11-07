// Proposes an excerpt of words that occur exactly once in a conversation. See #agents-cli-convos.
import { readStored } from "../../chat/chat-log";
import { chatPaths } from "../../chat/chat-store";
import { findQuote, type QuoteLine } from "../../chat/quote";
import type { MapState } from "../../map/fold";
import { Refused, register } from "../registry";

/** The exit code of a call that cannot be read. */
const EXIT_USAGE = 2;

/** The id of the next excerpt of a card: the first number whose id is free, from zero. */
function freeId(map: MapState, card: string): string {
  let number = 0;
  while (map.nodes.has(`${card}:ex${number}`) || map.outBy.has(`${card}:ex${number}`)) number++;
  return `${card}:ex${number}`;
}

register({
  verb: "quote",
  summary: "Propose an excerpt of words that occur exactly once in a conversation",
  positionals: [
    { name: "card", kind: "id" },
    { name: "conversation", kind: "text" },
    { name: "words", kind: "text", optional: true },
  ],
  flags: [{ name: "text", kind: "text" }],
  run(call, io, ctx) {
    const { card, conversation } = call.positionals;
    const given = [call.positionals.words, call.flags.text].filter((w) => w !== undefined);
    if (given.length !== 1) {
      io.err(
        given.length === 0
          ? "give the words as the last argument or with --text"
          : "give the words as the last argument or with --text, not both",
      );
      return EXIT_USAGE;
    }
    const words = given[0] as string;
    let paths: ReturnType<typeof chatPaths>;
    try {
      paths = chatPaths(ctx.map.dir, conversation as string);
    } catch (error) {
      throw new Refused((error as Error).message);
    }
    const { map } = ctx.read();
    if (!map.nodes.has(card as string)) throw new Refused(`unknown node ${card}`);
    const lines: QuoteLine[] = readStored(paths).map((line) => ({
      n: line.n,
      spoken: line.kind === "spoken",
      speaker: line.speaker ?? "",
      at: line.at ?? "",
      session: line.session ?? "",
      text: line.text ?? "",
    }));
    const found = findQuote(lines, words);
    if (!found.ok) throw new Refused(`nothing quoted: ${found.reason}`);
    const id = freeId(map, card as string);
    ctx.map.write([
      {
        type: "quoted",
        id,
        card,
        words,
        conversation,
        session: found.session,
        line: found.n,
        start: found.start,
        end: found.end,
        speaker: found.speaker,
        at: found.at,
      },
    ]);
    io.out(
      `#${id} is proposed as an excerpt: message ${found.n}, span ${found.start} to ${found.end}`,
    );
    return 0;
  },
});
