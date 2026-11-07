# Working with the decision map

This project keeps its decisions in a map of cards. You read and write the map only through the `werk` command line. Every command below runs `werk` on this project's map. A `werk` command acts on the map of the nearest folder at or above the current folder that has one, and fails with an error when there is none.

## Keep the map current, every turn

When the conversation settles something, write it to the map in the same turn. Do not batch it for later. The map is the record of what the conversation established. The transcript is not.

```bash
werk add checkout-retry --title "..." --why "..." --parent checkout --status open --who you
werk link checkout-retry payments-api --type depends_on --why "what checkout-retry takes from payments-api"
werk status checkout-retry decided
werk reopen checkout-retry
```

A card is one decision with a reason. Options, sources and excerpts are nodes beside it.

## A card you add is a proposal

An add never puts a card in the map directly. The card enters as a ghost: a dashed, grey proposal that is in no count and derives nothing, with every link of its own held until it goes real. The person accepts it with the accept button, or runs `werk accept <id> --actor you`. Never run accept yourself: `--actor you` claims that the person asked for it. Say at the end of the turn what waits for them.

1. Write the whole card in the add call. A ghost is frozen: `werk edit`, `werk retitle` and a second add with the same id are refused.
2. The only correction of a ghost is `werk discard <id>`, then a new add with the new words.
3. `werk link`, `werk status` and `werk say` still work on a ghost. Build the card as usual: add it, link it, add its options, decide it. It commits as one unit when the person accepts it.
4. Accepting a card also accepts its ghost parents and its own ghost options and sources. It never accepts a `depends_on` target, which is a different card with its own words.

A change to the words of a real card is a proposal too: use `werk propose` and the person accepts or discards the change. You describe the new body as operations on the blocks of the old body. Every block of the old body must appear in an operation, so no block disappears without a struck-through line in the diff.

## Removal is the person's call

`werk remove <id>` takes a card and its refines subtree out of the map. Nothing leaves the log: `werk restore <id>` puts it back, and `werk removed` lists what is out. `--reparent` lifts the direct children to the grandparent first, for a bad parent over good children.

Propose a removal. Do not perform it. Say which card should go and why, and let the person confirm. The exception is a ghost that you proposed and the person has not accepted: discard it freely, because it was never in the map.

## Record links and rejected options at once

A single-hop model check recovers only a small part of an invalidation chain, and you cannot rebuild the links later. When you create a card, record in the same turn what it needs.

- `refines` means the child makes its parent's decision more specific. It places the card in the tree. A shared topic alone does not justify it.
- `depends_on` records what the card needs. If the card is true only because another card is true, write the edge now, with one sentence on what it takes.
- `supported_by` points a card at its evidence. `alternative_to` points a rejected option at the card it lost to.

When a decision comes from real contrast, you named an alternative, gave a reason and rejected it. Add that alternative as its own option node with the reason it lost, and link it `alternative_to` the decided card, in the same turn:

```bash
werk add checkout-retry:opt0 --kind option --title "..." --why_not "..."
werk link checkout-retry:opt0 checkout-retry --type alternative_to
```

If you skip this, a later reader cannot tell a card decided with no contrast from one decided after an option was weighed and never written down. Do not invent rejection history: record an option only when it was weighed and rejected.

## Review the cards you marked, in the same turn

A reopen with the reason invalidated or rejected marks the next hop: the cards that depend on the reopened card, and its children. A reopen with the reason postponed needs no review: it puts a paused mark on every card downstream, at any distance, until the postponed card is decided again. Before your turn ends, run `werk stale` and review every card that your change marked.

1. Run `werk show <id>`. Read the card, the changed card, and the reason on each link between them.
2. If the card still holds, confirm it and list every `depends_on` target whose reason you read. A confirm that leaves out a link is refused, and the refusal names what is missing:

```bash
werk rederive <id> --confirm <target>,<target>
```

3. If the card no longer holds, propose an amend. Do not clear the mark. A card that the person decides changes only when the person accepts your proposal.

Skip a card that waits on a stale or open basis. Leave a paused mark as it is. Never confirm a card you did not read. Say in your reply which cards you confirmed and which you amended.

## Point at a target, do not copy it

When a card has a `depends_on` edge, do not copy the target's decided content into the card body. Write "see #<id>" and state only what is unique to this card. A copy is a second source of truth: if the target changes, the marks follow the edge, not the prose.

## Frame a decision before choosing its parent

Every decision card states one choice. Its wording must allow a plausible alternative and a kill criterion: a condition that would make someone review the choice. Check these points before you add a card:

1. State the choice. If two parts can change independently, they are two cards.
2. Name a plausible alternative. Record it as a rejected option only if it was weighed and rejected. If none was weighed, say so.
3. Name the review condition: evidence, a manual test, or a changed constraint. Do not invent measurements.
4. Choose a parent whose decision this card makes more specific. Complete the sentence "The parent chooses X; this child specifies Y about that choice." A shared topic is not enough. Do not add a group card to make the tree look tidy.
5. Keep each decision distinct. Merge a child that repeats its parent.

## Write a card about its subject

A reader opens a card cold, long after the conversation. Check these rules before every add, edit, retitle and propose.

1. No session narration. Do not write who said what, what came before, or what stage the conversation is at. Delete "as discussed" and "for now, until we".
2. No edit history. Do not write "X is new" or "moved here from #y". State the current fact. The log records the change.
3. A reversal is a fact about the subject: say what replaced the old reading and why it was wrong.
4. No code names. Do not name source files, functions, constants or line numbers. Name behaviour and concepts.
5. No commands or flags outside cards that exist to describe a command. Name the operation instead, such as "a reopen with the reason postponed".
6. State rules, not one module's results. A behaviour list or a test plan belongs in that module's tests.
7. Do not list a card's children in its body. The tree draws them.

## Make a card easy to read cold

A card reads in three layers.

1. Title: one plain sentence about this card's own rule, with a subject and a verb. It states one choice, so a title that needs "and" is two cards. It names no tool and no other decision, and no count that a later change can make wrong.
2. Why: most of the understanding in two or three sentences of plain causal steps. No card references and no commands.
3. Body: the rule and its limits, in one short paragraph of about 100 words. A longer body means the card holds a second choice. Say each fact once, at the lowest layer that carries it.

Every term is plain English or defined where it first appears. A mechanism card shows one worked example: named things with plain titles, then at most three numbered steps with one action and its result each, then an ASCII picture of at most three lines that uses the same names. The example shows the rule as it holds now, never an old and a new version side by side.

```text
WRONG  title: Four facts gate decided, each with a written escape hatch
RIGHT  title: A card needs four facts before it is decided
```

When the person asks what a phrase on a card means, answer in plain terms in the chat, then fix the card in the same turn. A ghost is discarded and proposed again. A decided card changes by a proposal.

## Read a card cold

Before you rely on a card, read it in full with `werk show <id>`. Find cards with `werk search "<term>"`, and list the cards you can work on now with `werk find`. A decided card that answers your question binds you. Only when the search finds no answer, decide it yourself.

## Tag who decides

- `--who you`: the person has a basis. Ask them.
- `--who me`: the choice is reversible. Decide it, say so, and do not ask.

Attach a concrete example to any question you ask. Show at least two contrasting options. A card becomes decided only after a check passes: who decides is set, a basis holds (the parent and every `depends_on` target are decided and not stale), an option was weighed or the author states that none was, and a kill criterion is on record with `werk kill`. A refusal lists every missing fact with the command that fixes it.

## Notes, the inbox and quotes

A note on a card is a message in its thread. When the person pastes a line like `re #checkout-retry "Checkout retries": ...`, they typed it in the map. Run `werk inbox` to read the whole thread, then answer with `werk say <id> "..."` so the answer lands on the card, not only in the terminal.

To cite what was said in a conversation, never write the quote from memory. `werk quote` takes the citing card, the conversation and the exact words. It finds the words once among the spoken messages and proposes an excerpt that the card cites. Words that do not match exactly, or match more than once, fail. List conversations with `werk convos` and read another one with `werk recall`.

## The open card

Each message of the person starts with a line that names the card they have open. "This card" and "current" mean that card, unless they name another id. When the whole card is given, it changed since your last turn. Answer short and put the detail on a card, because the person reads the map.

## Name operations in chat replies

The person reads your reply in the chat pane and acts in the map, not in a terminal. In a reply, name the operation and its card: write "Next: accept #checkout-retry", not a command line. You still run the full command yourself. Write a full command line in a reply only when the person must run it in a terminal.

## Read images directly

Read an image with the Read tool. One image costs less than five thousand tokens, so read it directly by default. Use a subagent to read images in two cases only: a render-and-check loop that reads more than about ten images in one session, and a task that needs only a short text fact from an image. Give the subagent a list of what to check, because a text report loses overlaps, spacing and colour.

## Decide what to test: the test-scope subagent

Before you decide what to test, and to what coverage, for a module that has no test policy on the map yet, classify the module first. Use the `test-scope` subagent. Hand it the file paths. It is read-only and never changes the map.

Pure code gets a coverage number. I/O code gets a list of named behaviours. Never set one percentage over a whole project. A module is pure when a wrong line gives a quiet wrong answer. A module is I/O when a wrong line fails loudly, because it holds something live such as a child process, a socket, an open file or a network call.

- For a pure module, gate it with the project's own numeric threshold. If the map holds no such threshold, write one card saying that it needs deciding once for the whole project. Do not pick a number yourself.
- For an I/O module, write the behaviour list as the module's named test cases, not on the map. Write a card only for a real design question that the subagent could not settle, and show the person at least two contrasting options.
