// The composer's menu logic: which word asks for a menu, what the menu lists, and what a choice
// writes. See #chat-composer-menus and #chat-command-source.
import { type IndexNode, MAX_RESULTS, search } from "./header-index";

export type Trigger = {
  kind: "/" | "#";
  /** Where the word starts, and where a choice stops replacing: the end of the word. */
  start: number;
  end: number;
  /** The typed text after the trigger, up to the caret. */
  text: string;
};

/**
 * The menu that the word ending at the caret asks for. A word opens one when it starts with a slash
 * or a hash sign at the start of the text or after whitespace, and holds no second slash, hash sign
 * or backtick. A backtick before the trigger makes the word start with the backtick, so it opens none.
 */
export function triggerAt(draft: string, caret: number): Trigger | undefined {
  let start = caret;
  while (start > 0 && !/\s/.test(draft[start - 1] as string)) start -= 1;
  const word = draft.slice(start, caret);
  const kind = word[0];
  if (kind !== "/" && kind !== "#") return undefined;
  const text = word.slice(1);
  if (/[/#`]/.test(text)) return undefined;
  let end = caret;
  while (end < draft.length && !/\s/.test(draft[end] as string)) end += 1;
  return { kind, start, end, text };
}

/** The command names that start with the typed text, case ignored. */
export function slashItems(commands: string[], text: string): string[] {
  const typed = text.toLowerCase();
  return commands.filter((name) => name.toLowerCase().startsWith(typed));
}

/** The card ids in the header search's order, then cards whose title holds the text, up to its limit. */
export function hashItems(nodes: IndexNode[], text: string): IndexNode[] {
  if (text === "") return [];
  const byId = search(nodes, `#${text}`);
  const seen = new Set(byId.map((node) => node.id));
  const typed = text.toLowerCase();
  const byTitle = nodes.filter(
    (node) =>
      node.kind === "card" && !seen.has(node.id) && node.title.toLowerCase().includes(typed),
  );
  return [...byId, ...byTitle].slice(0, MAX_RESULTS);
}

/** Replaces the word with the trigger, the name and one space. The caret goes after the space. */
export function choose(
  draft: string,
  trigger: Trigger,
  name: string,
): { draft: string; caret: number } {
  const written = `${trigger.kind}${name} `;
  // A space after the word is the one space of the choice.
  const after = draft[trigger.end] === " " ? trigger.end + 1 : trigger.end;
  return {
    draft: draft.slice(0, trigger.start) + written + draft.slice(after),
    caret: trigger.start + written.length,
  };
}
