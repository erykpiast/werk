# Decision audit: map, align, chat, chat tabs, agent instructions, agent command line

Date: 2026-12-26. Scope: all 151 decided cards under #map, #align, #chat, #chat-tabs,
#agents-instructions and #agents-cli. No card in scope had a pending change or a stale mark.

Method: I read the code. I did not run the test suite or open a page. I checked the decide
check and the fold with events in memory, and "add a project" with a throwaway folder.
The working tree changes while other agents edit it. Line numbers can move.

## Count

| Area | Met | Partly | Not built | Contradicts | Not verified |
| --- | --- | --- | --- | --- | --- |
| map (59) | 30 | 11 | 3 | 14 | 1 |
| align (12) | 6 | 5 | 1 | 0 | 0 |
| chat (41) | 25 | 10 | 0 | 6 | 0 |
| chat tabs (20) | 11 | 5 | 1 | 3 | 0 |
| agent instructions (6) | 4 | 2 | 0 | 0 | 0 |
| agent command line (13) | 5 | 5 | 0 | 3 | 0 |
| **Total (151)** | **81** | **38** | **5** | **26** | **1** |

"Met" means that the code agrees on reading. It does not mean that a test or a run proves it.

## The code contradicts the card (26)

| # | Card | Gap | Size |
| --- | --- | --- | --- |
| 1 | map-local-ignore, build-board-local | A project that werk adds gets no ignore file. `addProject` creates `log.jsonl` (`src/projects.ts:91`), so `createMapFolder` then returns early (`src/log.ts:36`). Git can commit the chat logs and `serve.lock`, which holds the server token. | S |
| 2 | map-reopen-only-leaves-decided | `status` moves a decided card to open or proto with no mark (`src/cli.ts:975`). | S |
| 3 | map-wait, map-review-confirm, map-paused, agents-cli-review | A card becomes decided, or a stale card is confirmed, on an open or stale basis. `contract()` and `rederive` do not read the state of the basis (`src/cli.ts`, `src/amend.ts`). | S |
| 4 | map-contract | The parent does not count as a basis. A missing option is not listed when "who" is not set. `add` accepts `--no-basis` and `--unchallenged` with no reason (`src/amend.ts:41`, `:49`; `src/cli.ts:888`). | M |
| 5 | map-frozen | A decided card takes a new or changed depends_on reason, loses its kill criteria with `kill --clear`, and loses its last option with `remove` (`src/cli.ts` cases `link`, `kill`, `remove`). | S |
| 6 | map-restore | A restore brings back one node only. Children, options, excerpts and moved children stay out (`src/fold.ts`, `src/cli.ts` `restore`, `src/server.ts` `/api/node/restore`). | M |
| 7 | map-log-refuse | One bad log line stops every read (`src/log.ts:22`). The fold applies no rule and sets no line aside. There is no rule module for each event type (`src/fold.ts`). | L |
| 8 | chat-always-allow | One allow file serves all conversations (`src/permission.ts:144`, `src/agent.ts:473`). | M |
| 9 | chat-context-pie | `POST /api/context/clear` still deletes the chat log (`src/agent.ts` `clearContext`, `src/server.ts:967`). The page does not call this route. | S |
| 10 | chat-open-card | A new agent after a model switch or a resume gets only the one-line tag (`src/agent.ts:1343`). A message with no card names `~home`, not the requirements top card (`src/server.ts:749`). | S |
| 11 | chat-images | The server trusts the content type of the page and accepts image names that it never stored. The send drops an image that still uploads. A refusal is an alert, not text on the chip. The page checks no size (`src/server.ts:703`, `web/app.js:2607`). | M |
| 12 | chat-command-source | The menu lists files from disk and a fixed list. It does not list the names from the start event, and the page reads them once (`src/commands.ts`, `web/app.js:4143`). | M |
| 13 | chat-model | Opus alone is `claude-opus-5-6[1m]`. The card says `claude-opus-5-6`, and the server refuses that id (`src/server.ts:1001`). Change the code or the card. | S |
| 14 | chat-tabs-park | A tab with an unclicked offer is never parked (`web/app.js:2081`). | S |
| 15 | chat-tabs-recall, agents-cli-convos | Recall reads a reference as name, session prefix, then card. The cards say session, card, name, session prefix (`src/convos.ts:121`). | S |
| 16 | chat-title-small-model | werk tries a title two times, not one (`src/convo-manager.ts:189`). | S |
| 17 | agents-cli-args | A missing id exits 1, not 2. An unknown flag exits 0 (`src/cli.ts:396`). I ran both. | M |
| 18 | agents-build-rule-titles | The card reviewer gets the instructions but no rule titles (`src/build-rules.ts:20`). | S |
| 19 | map-proposal | `edit` and `retitle` change the words of an open or proto card with no proposal. #agents-cli-write allows this, so the two cards conflict. Decide which card is right. | S |
| 20 | map-local-ignore-map-folder-werk-holds | The lock file is `serve.lock`, not `lock` (`src/server.ts:57`). | S |
| 21 | map-links | A source can get a parent. Only an option is refused (`src/cli.ts` `add`, `link`). | S |

## Not built (5)

| Card | Gap | Size |
| --- | --- | --- |
| map-review-model | The stale-card reviewer starts with no model, advisor, effort or permission mode (`src/mark-review.ts:84`). | S |
| map-proposal-reason | `propose --depends-why` does not exist. A direct relink replaces the reason at once. | M |
| agents-cli-sample-build-leaves-screenshots | The build is not asked for screenshots or a note. The result source shows none (`src/prototype.ts`, `src/cli.ts` `linkEvidence`). | M |
| agents-place-root | No prompt holds the "would a user notice" test (`prompts/`). | S |
| chat-tabs-park-menu-row-shows-first | A row with no message is empty, not "New conversation" (`web/app.js` menu row). | S |

## Partly built (38)

| Card | Gap | Size |
| --- | --- | --- |
| map-review, map-wording-reach | The reviewer definition `mark-reviewer` is only in `.claude/agents`, so other projects do not get it. It also gets no wording rules. I did not run it in another project. | S |
| map-tree | A new map has no `what` and `how` cards. No code creates them. | M |
| map-log-actor | An event names only `you` or `agent`. It has no person name and no agent role. | M |
| chat-log, chat-tool-collapse | A line has no session id and no kind. The open-card line is not logged. A call keeps one input, cut to 80 characters (`src/agent.ts`). | M |
| chat-turns | A part that the agent writes on its own gets no server-named turn. There is no turn start event (`src/agent.ts` `emit`). | M |
| chat-stream, chat-render-in-page | A streaming block is raw text. Markdown waits for the final block (`web/app.js` `applyDelta`). | M |
| chat-tabs-signal | No card on the map shows that a conversation runs on it (`web/`). | M |
| chat-tabs-reload | A change reloads the whole page. No part is replaced in place. | L |
| agents-cli-propose | The printed diff uses `==` and `~~`, not `{+ +}` and `[- -]`. `--depends-why` is missing (see above). | S |
| map-trace | An "amended" mark shows no new why or title (`src/fold.ts:183`). A paused trace shows no link type. | S |
| map-ghost-thread | The card page and `show` print no "proposed again" marker. Only the inbox does. | S |
| map-excerpt-pointer | The pointer takes the current session of the conversation. The position skips bad and empty lines (`src/convos.ts:325`). | S |
| map-excerpt-frozen | A quote writes `node.proposed`, not an event type of its own. | S |
| map-rollup | The printed rollup leaves out the postponed count (`src/cli.ts` `rollupLine`). | S |
| map-folder | A `.werk` folder with no log counts as a map (`src/project.ts` `findRoot`). | S |
| map-review-asks | The reviewer does not set the automatic mode. Its log keeps no asks. | S |
| chat-approval | Escape in the `/` menu also denies the open ask (`web/app.js:1619`). | S |
| chat-stop-hover | The stop control stays invisible on keyboard focus (`web/style.css:158`). | S |
| chat-background-agents | The server keeps task names and filters nested tasks. The card says that it keeps only a count. Change the card if this is wanted. | S |
| chat-context-pie-reload | A clear parks the conversation and opens a new one. No shown-from position exists. The page result is the same. Change the card. | S |
| chat-crash-retry-success | werk records each retry. Nothing calls `crashRetryVerdict`, so no screen or command shows the share. | S |
| chat-tabs-reap | After a server restart, a tab that returns does not start its agent at once. | S |
| chat-tabs-signal-parked-no-pane | A tab parked in this page keeps its offer and blinks the menu after its agent stops. | S |
| chat-assistant-topics | A subagent result gets its topic from the prefix that the model writes. If the model forgets it, the topic is lost. | S |
| align-diff | No prompt forbids a "before and after" pair or a rewritten card as plain text. | S |
| align-ephem, align-build-options, align-build-tier, agents-cli-sample | No screenshot or note. No cap of 5 options. One tier serves all options. The source links to the option, but #agents-cli-sample says the question card. | M |
| agents-instructions | The text names one person and holds werk-only rules. Some commands do not start with `werk` (`prompts/agent.md`). The mark reviewer gets no text. | S |
| agents-selfcontained | Shipped prompts cite werk cards (`src/agent.ts:310`, `src/mark-review.ts:33`). | S |
| agents-cli-read | Search terms are literal text, not patterns (`src/search.ts:32`). `find` prints another line shape than `search`. The rollup omits postponed. | S |
| agents-cli-convos-inbox-after-number | `show` prints no Thread section. An inbox line has no author. | S |
| agents-cli-convos-recall-thinking | `recall --thinking` reads thinking from the chat log only, not from the transcript. The chat log now holds some thinking, so check the card. | S |
| agents-cli-name | `AGENTS.md:17` says `node src/cli.ts`. That command fails on Node 25. `bun src/cli.ts` works. | S |

## Not verified

- map-depends-layer: it is a rule for the content of cards. I did not check each card link against it.
- All "met" page behaviour: I read the code and did not open a page.

## Decisions of this session in the map manager queue

| Request | State in code | Size |
| --- | --- | --- |
| r1 (every tab closes except the assistant) | Met. | |
| r10 (no subagent commands in the assistant chat) | Met. | |
| r11 (a log view of all subagents with search) | Not built. `subagents.jsonl` is written and nothing reads it. The form is still open. | L |
| r14, r15 (a topic pill filters the chat) | Built. I did not reproduce the report that a sent message does not show in the topic view. The code holds a fix path (`src/topic-thread.ts` `topicMark`). | |
| r16, r17 (chat history table in the Flow view) | Built (`web/chat-history.js`, `src/chat-reader.ts`). | |
