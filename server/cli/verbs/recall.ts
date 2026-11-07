// Prints messages of a conversation. See #agents-cli-convos.
import { readStored } from "../../chat/chat-log";
import { CHAT_NAME, chatPaths, isConversationName } from "../../chat/chat-store";
import { DEFAULT_MAX_CHARS, formatMessage, recall } from "../../chat/recall";
import { Refused, register } from "../registry";

const DEFAULT_CONTEXT = 2;

function count(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new Refused(`--${flag} is a whole number`);
  return Number(value);
}

register({
  verb: "recall",
  summary: "Print messages of a conversation, found by session id, card id, name or session prefix",
  positionals: [{ name: "ref", kind: "text" }],
  flags: [
    { name: "grep", kind: "text", repeatable: true },
    { name: "context", kind: "text", optionalValue: true },
    { name: "tail", kind: "text" },
    { name: "max-chars", kind: "text" },
    { name: "tools" },
    { name: "thinking" },
  ],
  run(call, io, ctx) {
    const ref = call.positionals.ref as string;
    // A reference that could not name a conversation or start a session id is refused before any read.
    if (!isConversationName(ref))
      throw new Refused(`not a conversation name: ${JSON.stringify(ref)}`);
    const lines = readStored(chatPaths(ctx.map.dir, CHAT_NAME));
    const { map } = ctx.read();
    // The one conversation of v0 has no home card, so a card id never names it.
    const bySession = lines.some((l) => l.session?.startsWith(ref));
    if (ref !== CHAT_NAME && !bySession) {
      const hint = map.nodes.has(ref)
        ? "no conversation has that card as its home card"
        : "no conversation matches";
      throw new Refused(`${hint}: ${ref}`);
    }
    const context = call.flags.context;
    const shown = recall(lines, {
      grep: (call.flags.grep ?? "").split("\n").filter((term) => term !== ""),
      context:
        context === undefined
          ? 0
          : (count(context === "" ? String(DEFAULT_CONTEXT) : context, "context") as number),
      tail: count(call.flags.tail, "tail"),
      maxChars: count(call.flags["max-chars"], "max-chars") ?? DEFAULT_MAX_CHARS,
      tools: call.flags.tools !== undefined,
      thinking: call.flags.thinking !== undefined,
    });
    for (const line of shown) io.out(formatMessage(line));
    return 0;
  },
});
