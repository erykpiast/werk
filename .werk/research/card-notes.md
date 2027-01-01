# How agents use card notes

## Answer

Agents almost never see a note in normal work. No prompt and no command gives an agent the notes on a card.

- The note on #build-retry-cap: the server wrote it, not a chat agent. No agent changed an action because of it.
- Older notes: some agents read them, mostly by a search in the raw log. In a few cases the note helped a decision.

## The note on #build-retry-cap

- It is event 4165, 2026-11-06, in `.werk/log.jsonl`.
- `werk serve` writes it after a diagram run (`src/server.ts`, `onRestructure`). The diagram agents give the reason text.
- 35 cards got the same text. All 89 notes in the log today are of this kind.
- Who got it: two helper agents of the map rewrite on 2026-12-27, inside a dump of all cards. Their later messages do not mention it.
- This research session also read it.

## Who can see a note (code)

| Path | Shows notes? |
| --- | --- |
| Card page in the browser | Yes, "Notes on this card" (`web/app.js:962`) |
| `werk inbox` | Only notes by `you` (`src/cli.ts:2317`). Empty today |
| `werk show`, `werk search` output | No |
| Prompts for chat, map manager, planner, builder, reviewer | No note text is added |
| Plan records | Skip `note.added` (`src/plan-record.ts:18`) |
| Raw log search (`grep`, `jq`) | Yes, for any agent that reads files |

Ways to write: `werk say`, and the server after a diagram run. The page and the chat box create no note.

## What the prompts say

- `prompts/agent.md:119-121`: when Eryk pastes `re #id`, run `werk inbox`, then reply with `werk say`.
  This is out of date. His chat message creates no note, so the inbox does not have it.
- `prompts/agent.md:403`: run `werk inbox` from a terminal.
- `src/agent.ts:278`: the chat prompt lists `werk say`.
- No prompt tells an agent to read the notes of a card.

## Logs: all cards

Writes. The log before the 2026-10-28 rework (`.werk/log.jsonl.before-rework-2026-10-28`) holds 324 notes:
318 by agents, 1 by `you`, 5 about the diagram. Today's log has none of the 318 agent notes.

Reads of notes that another session wrote (counted by hand, so a lower bound):

- About 10 chat conversations saw such a note. Most saw it by accident, in a log search.
- 1 build ticket (werk/57): passes 2, 4 and 6 read notes of earlier passes.
- 6 chat conversations ran `werk inbox`. It can show only the 1 test note by `you`.

## Three examples

1. Chat `werk-mc-askqa`, 2026-09-15. Eryk: "this shoulnt be stale". The agent searched the log, then wrote
   "later build notes (seq 1246–1249) implement the answer channel". It then cleared the stale mark.
2. Build werk/57, pass 4. It found the note of an earlier pass and wrote
   "I did not write a second card for the same decision." A proposed card also showed this, so the note was not the only cause.
3. #build-retry-cap: the note was in the card dump of the rewrite helpers. No effect seen.

## Limits

- Claude Code transcripts start on 2026-12-15. Older ones are gone.
- Chat logs start on 2026-09-10. Each tool result is cut at 4000 characters (3207 of 19776 are at the limit). A note after the cut is not visible.
- Build run logs start on 2026-10-19.
- The search matched a piece of each note's exact text. It misses a reworded or short quote.
- I searched only transcript folders with `werk` in the name, and the `.werk` folders of this repository's worktrees.
- A read with no mention afterwards does not prove that the note had no effect.
