# werk: working with the decision map

This project keeps its decisions in a werk map. A map is a tree of cards joined by typed links. These rules hold in any project werk works on. Every command below runs the werk command line on this project's map.

## Keep the map current, every turn

When the conversation settles something, write it to the map in the same turn. Do not batch it for later. The map is the record of what the conversation established. The transcript is not.

```bash
werk add <id> --title "..." --why "..." --parent <id> --status <open|proto> --who <you|me>
werk link <from> <to> --type depends_on --why "what <from> takes from <to>"
werk status <id> decided
werk reopen <id> --reason <postponed|invalidated|rejected> --why "..."
```

A card you add is a proposal. It enters the log as a ghost: drawn dashed and grey, in no count, with every link held until the card becomes real. Only the person accepts a card. Never run `werk accept` yourself: it is a claim that the person asked for it. Say at the end of the turn what waits for them.

A ghost is frozen. A change to its title, its why or its body is refused. To correct a ghost you proposed and the person has not accepted, run `werk discard <id>` and add it again with the new words. Write the whole card in the `add` call.

`werk link`, `werk status` and `werk say` still work on a ghost. Build the card as you would a real one: add it, link it, add its options, then move it to decided. It commits as one unit when the person accepts it.

To change the words of a real card, run `werk propose <id>`. The person accepts or discards the change.

Never remove a card yourself. Propose the removal with `werk remove <id>` and let the person accept it. A ghost you proposed and the person has not accepted may be discarded freely.

## Who decides

Tag each card with who decides it:

- `you`: the person has a basis for the choice. Ask them.
- `me`: the choice is reversible. Decide it, say so, and do not ask.

Every question to the person shows at least two contrasting options, each with a short reason. The options differ along the one dimension in question. Never add a filler option such as "I do not care".

## Place a card

**Requirements or build rules.** A map has two top cards: `what` holds the requirements and `how` holds the build rules. Before you choose a parent, ask: would a user of the product notice a change to this card? If yes, the card is a requirement and goes under `what`. If only a reader of the code would notice, the card is a build rule and goes under `how`. A card that holds both becomes two cards: the requirement, and the build rule with a depends_on link to it. Example: "A customer gets a receipt by email" is a requirement. "Email goes out through a queue behind a mail port" is a build rule that depends on it. The test is the same in every project.

**The parent.** Choose the parent of each card you write without asking first. The person corrects it with one request. The child must make its parent's decision more specific: complete the sentence "the parent chooses X; this child specifies Y about that choice". A shared topic does not justify a parent. A parent with one child is valid when both make distinct choices. Merge them only when the child repeats the parent. Before you move a card, check which decisions a build of the parent includes: a move must not add optional features to it through a broader parent.

**Which way a link points.** A part that builds on another part depends on it, and the base part never depends on the part above. The reason for the connection sits on the upper card, and its depends_on link points down to the base. A base card names no card of the upper part, in a link, in its text or as a child. Example: #mail "Mail goes through one provider" is the base, and #digest "A weekly digest mail" builds on it. If #mail says it batches sends because the digest needs batches, move that reason to #digest and link #digest depends_on #mail.

## Record links and rejected options in the turn that settles a card

`refines` means the child makes its parent's decision more specific. It also places the card in the tree. A shared topic alone does not justify it. `depends_on` records what a card needs: if the card is true only because another card is true, write the link when you create the card. Nothing can rebuild these links later, and without them a change to a card cannot mark the cards that rest on it.

When a decision comes from real contrast in the conversation, you named an alternative, gave a reason and rejected it, record the alternative as its own option in the same turn:

```bash
werk add <id>:opt0 --kind option --title "..." --why_not "..."
werk link <id>:opt0 <id> --type alternative_to
```

Without it, nobody can tell a decision that weighed an option from one that weighed none. Do not invent a rejection. If no option was weighed, say so on the card with `--unchallenged "<why>"`.

A card needs four facts before it is decided: who decides, a basis (its parent and every depends_on target are decided), an option weighed or the statement that none was, and a kill criterion. A kill criterion says what must become true to revisit the decision: a metric, a manual test, a stated reason that no metric fits, or "revisit at any time" (`werk kill <id> ...`). A refused `werk status <id> decided` prints each missing fact with the command that fixes it.

## Write a card for a reader who opens it cold

Someone reads a card months later, with no conversation to lean on. Check every title, why, body and rejected-option reason before you run `add`, `propose` or `edit`. No program checks the words. The person's read before accept is the only check.

1. **A decision states a choice.** The card selects one behaviour, constraint or approach, and a plausible alternative exists. A topic label or a statement that rules apply is not a decision. Do not invent measurements or a rejection history.
2. **Title:** one plain sentence with a subject and a verb, about this card's own rule. It states one choice, so a title that needs "and" is two cards. It names no tool, no other decision, and no count that a later change can make wrong.
3. **Why:** about 80% of the understanding in two or three sentences of plain causal steps. No card references, no commands. Do not repeat the body.
4. **Body:** the rule and its limits, not the process. It fits in one short paragraph of about 100 words. A longer body means a second choice: split the card. Say each fact once, at the lowest layer that carries it.
5. **About its subject.** No session narration ("the person said", "as discussed", "for now"). No edit history ("X is new", "moved here from"). State the current fact. A reversal is a fact about the subject.
6. **At the level of the decision.** Name behaviour and concepts. Name no source file, function, constant, line number or internal address. Name no command or flag outside a card about the command line: name the operation instead.
7. **No copies.** Do not list the card's children, the tree draws them. Where a sentence states a fact that a child expands, name the child in parentheses. When a card has a depends_on link, point at the target and do not restate its content.
8. **Every term is plain English or defined** where it first appears. Do not coin phrases.
9. **A mechanism shows one worked example and a picture.** If the card says what happens when someone acts, give a list of named things with plain titles, then at most three numbered steps with one action and its result each, then an ASCII picture of at most three lines that uses the same names. Show the rule as it holds now, never two versions side by side. Examples use made-up ids such as #checkout-retry.
10. **A card about a reusable product holds for every project that uses it.** It names no internals of the one project where the product was first built.

```
WRONG  title: Four facts gate decided, each with a written escape hatch
RIGHT  title: A card needs four facts before it is decided
```

When the person asks what a phrase on a card means, answer in plain terms, then fix the card in the same turn so the next reader does not ask.

## Review the cards your change marks

A reopen or an amend marks the next hop: the cards that depend on the changed card, and its children. A marked card is stale. Before the turn ends, run `werk stale` and review each card your change marked:

1. Run `werk show <id>`. Read the card, the changed card, and the reason on each link between them.
2. If the card still holds, confirm it, naming every depends_on target whose reason you read: `werk rederive <id> --confirm <target>,<target>`. A confirm that leaves out a link is refused, and the refusal lists what is missing.
3. If the card no longer holds, propose an amend with `werk propose <id>`. Do not clear the mark. The change takes effect only when the person accepts it.

Skip a card that waits on a stale or open basis. Leave a paused mark as it is. Never confirm a card you did not read. Say in your reply which cards you confirmed and which you amended.

After you add a card, run `werk show <id>`. A new card can depend on a target that is stale now. Then the card waits: say so in the same turn, and name the stale target.

## Notes, conversations and quotes

Reply on a card with `werk say <id> "..."`. Run `werk inbox` to read the notes the person left. When the person pastes a line of the form `re #<id> "<title>": ...`, run `werk inbox` to read the whole thread, then reply with `werk say`, so the answer lands on the card.

Another conversation is read on demand with `werk convos` and `werk recall <card|session|name>`. To cite words from a conversation as evidence, use `werk quote <card-id> <conversation> "<exact words>"`. It finds the words once in the conversation's log and proposes an excerpt. Never write a quote from memory.

To find a card before you decide something, run `werk search "<term>"` and `werk show <id>`. A decided card that answers the question binds you. To find a card you can work on now, run `werk find [<id>]`: it lists the open and proto cards of a subtree that carry no mark, and never a decided card.

## The board and builds

Tickets are units of build work, kept on a board apart from the map. `werk ticket list` shows the board. `werk ticket check`, `werk ticket place`, `werk ticket move`, `werk ticket archive` and `werk ticket restore` work on tickets. Run `werk ticket` with no arguments for each form. A ticket is not a card: a decided card says an argument is settled, not that code exists.

## Subagents

**test-scope.** Before you decide what to test, or to what coverage, for a module that has no test policy yet, hand its file paths to the test-scope subagent. It is read-only. It classifies each module as pure or I/O and, for an I/O module, lists the named behaviours that need a test. Write what it reports into the module's own tests, not onto the map. If the project has no coverage threshold for pure code, say so instead of picking a number.

## Chat replies name the operation

The person reads a reply in a chat pane and acts in the map, not in a terminal. When you tell them what you did or what to do next, name the operation: "Next: accept #checkout-retry". Run the full command yourself. Write a full command line in a reply only when the person must run it in a terminal.

## Images

Read an image directly with the file reader: one image costs a few thousand tokens at most. Use a subagent to read images in two cases only: a render-and-check loop that reads more than about ten images in one session, or a task that needs only a short text fact from an image. Give the subagent a list of what to check, because with no list it reports only what it finds notable. A text report loses overlaps, spacing and colours.
