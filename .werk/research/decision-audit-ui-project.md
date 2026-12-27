# Decision audit: app cards and build rules

Date: 2026-12-26. Read-only pass. No test run, no browser run. Other agents edit the tree now, so line numbers can move.

Scope: 213 decided cards under `#ui-*`, `#proj-*`, `#prin-*`, `#prod-*` and `#how`. `#v0` and open cards are not in scope.

## Decide this first

The `#how` card says that its rules describe the werk **v0** repository. `#v0-how` says the same. `AGENTS.md` tells agents to follow `#how` in this repository. This report lists the `#how` gaps in part 3. Do not fix part 3 until you decide which repository they apply to.

## Count per class

| Class | App cards (125) | `#how` (88) | All (213) |
| --- | --- | --- | --- |
| The code contradicts the card | 26 | 21 | 47 |
| Partly met | 39 | 27 | 66 |
| Not built | 11 | 22 | 33 |
| Met | 44 | 16 | 60 |
| Not verified | 5 | 2 | 7 |

Size: S is less than one hour of agent work. M is one focused change in some files. L is a new part or a large rewrite.

## Part 1: app and project cards

### Contradictions (26)

Data loss, safety and cross-project faults come first.

| Card | Gap | Where | Size |
| --- | --- | --- | --- |
| `#proj-list` | An unreadable list file counts as empty, so the next save erases it. The save does not use a rename. | `src/projects.ts:39-46` | S |
| `#proj-address` | An `/api` request with no project name goes to the last project. `<img src="/api/image">` sends no project name. | `src/server.ts` (`route`), `web/md.js:96`, `web/app.js:1391` | S |
| `#proj-display` | Drafts have no project key. A draft can appear in the same-named chat of another project. | `web/app.js:1024,3987` | S |
| `#ui-diagram-sync-agents` | The scout and the updater can write the map. They do not work in another project. | `src/sysdiag-sync.ts:161-191`, `.claude/settings.json:6`, `src/map-write-guard.ts:10` | M |
| `#proj-many` | Diagram sync and the mark reviewer work only where werk's own agent files are. | `src/sysdiag-sync.ts:166`, `src/mark-review.ts:84` | M |
| `#ui-board-control` | A trigger with no active run starts a whole `werk run`. | `src/board-routes.ts:487-503` | M |
| `#ui-board-control-trigger-waits` | The route moves the ticket to building at once. No trigger event exists. | `src/board-routes.ts:499-503` | M |
| `#ui-board-plan-stop` | A stop in the merge loop leaves "building". A stop in planning shows an error. Builders get no `SIGKILL`. | `src/board-routes.ts:531-543`, `src/board.ts:725` | M |
| `#ui-board-plan` | The plan shows "validating" in the final held-out run. A plan with a parked ticket stays "building". The writer log omits sessions. | `src/board-routes.ts:256`, `src/board.ts:798`, `src/plan.ts` | M |
| `#ui-board-failed-state` | A parked stuck ticket shows amber "Held by a failed set check", not red. | `web/ticket-view.js:101-107`, `src/run.ts:595` | S |
| `#ui-board-box-columns` | Steps of another pass can join the columns of the current pass. | `src/pipeline-layout.ts` (`layoutColumns`) | M |
| `#ui-board-stop-confirm` | Stop uses the native `confirm()`, with no "Stop" and "Keep running" buttons. | `web/board.js:1069` | S |
| `#ui-board` | A ticket with one retry shows no retry count. | `web/board.js:245` | S |
| `#ui-board-plan-approve` | The G2 box sits above the tabs, not under the agent log. This card conflicts with `#ui-board-plan-heldout`. | `web/board.js:674` | S |
| `#ui-page-writes`, `#ui-build-button-server-requests` (2 cards) | The page has a third map write: restore. | `web/app.js:624,3035`, `web/flow.js:373`, `src/server.ts:1112` | S |
| `#ui-remove-btn` | The confirmation is a dialog or `confirm()`, not inside the card. | `web/app.js:2914-3031` | M |
| `#ui-header-index` | The index holds only id and title. The header reads the whole map with all bodies. | `src/server.ts:1176`, `web/app.js:40,3637` | M |
| `#ui-tabs` | The browser stores the home and unknown ids as the last place. | `web/app.js:3523` | S |
| `#ui-layout-resize` | The chat pane goes to 300 px, not 320. The left pane has no 480 px minimum. There is an extra 760 px maximum. | `web/app.js:2824` | S |
| `#ui-kill-rows` | An open card with no criterion shows four "suggested" rows, not one dashed row. | `web/app.js:409-427` | S |
| `#ui-reflink` | A heading links card ids. | `web/md.js:215` | S |
| `#how-ui-neutral` | Surfaces are blue-grey and focus rings use the status blue, not neutral values. | `web/style.css` (`:root`, lines 333, 497, 891) | M |
| `#ui-measure` | Panels propose actions. 9 panel headers link to card ids that do not exist. | `web/measure-panels.js:185,808`, `web/measure.js:307-336` | M |
| `#ui-measure-waits` | The line is the median of the last 10 stops, not of the window. A stop opens nothing. | `web/measure-panels.js:800-865` | S |
| `#ui-measure-effort` | One dot for each finished build, not each finished ticket. A dot opens no passes or transcripts. | `src/measures.ts`, `web/measure-panels.js:227-252` | M |

### Partly met (39)

| Card | Gap | Where | Size |
| --- | --- | --- | --- |
| `#proj-serve-trust` | A `GET` with no token opens a project, and the open starts queued map requests. That `GET` starts an agent. | `src/server.ts` (`route`, `open`), `src/map-manager-feed.ts` | S |
| `#proj-locks-machine` | No machine lock. The hand-off works only on the same port, and no project shows as locked. | `src/cli.ts:435`, `src/server.ts:40` | M |
| `#proj-add` | A new project gets an empty log, not the two top cards. | `src/projects.ts` (`addProject`) | S |
| `#proj-names` | A third folder with the same name and parent name gets a duplicate name. | `src/projects.ts` (`listProjects`) | S |
| `#prod-no-screen` | No command for chat, permission answers, reorder, trigger, stop or project remove. | `src/cli.ts`, `src/server.ts` | L |
| `#prin-logic` | A prompt holds a retry loop with no limit. | `.claude/agents/sysdiag-updater.md:11` | S |
| `#ui-board-control-one-write` | Reorder and trigger have their own routes. The board write refuses no agent actor. | `src/board-routes.ts:467-505`, `src/board.ts:414` | M |
| `#ui-board-plan-events` | `plan.started` has no plan id. No "stopped" end. Steps for unknown plans pass. | `src/plan.ts:288`, `src/board.ts:702-748` | M |
| `#ui-board-stop-while-alive` | Stop works only for a Build-button process. The map card has no Stop. | `src/board-routes.ts:531`, `web/app.js:888` | M |
| `#ui-board-drawer` | Removed cards leave the Decisions list with no mark. | `web/app.js` (`decisionsOf`), `src/fold.ts:263` | M |
| `#ui-board-status` | The blocked sentence does not give the state of each blocker. | `web/ticket-view.js:93` | S |
| `#ui-board-ticket-no-empty-slots` | A retry count of 1 is not drawn. | `web/board.js:245` | S |
| `#ui-board-ticket-check-no-spec` | The pass line does not say that the stories check was skipped. | `src/ticket-verbs/check.ts` | S |
| `#ui-routes` | Modified clicks on board card links do not act as in a browser. | `web/board.js:967`, `web/app.js:2968` | S |
| `#ui-marks` | No status icons on tiles or card page. Tiles have no paused tag. | `web/app.js:258-284`, `web/style.css:961` | M |
| `#ui-subcards` | Tiles have no status icon. A bare reference loses its `#`. | `web/app.js:279`, `web/md.js:289` | S |
| `#ui-card-hero` | Why and finding do not render Markdown. Some views show raw backticks. | `web/app.js:312,734`, `web/graph-tree.js`, `web/flow.js:301` | M |
| `#ui-card-links` | An evidence row does not show the excerpt text. | `web/app.js:294` | S |
| `#ui-render` | A nested list splits into three lists. | `web/md.js:218-227` | S |
| `#ui-layout` | The Flow chat panel follows the window width, not the left pane width. | `web/style.css:1360` | S |
| `#ui-crumbs` | The third segment depends on the breadcrumb width, not the pane width. | `web/style.css:571,586` | S |
| `#ui-search` | An excerpt result has no kind colour. | `web/style.css:1021-1027` | S |
| `#how-ui-ref` | Body type is 14 px, not 13 px. | `web/style.css:121` | S |
| `#how-ui-text-fits` | A cut breadcrumb in a path of two segments has no full text on hover. | `web/app.js:654-662` | S |
| `#how-ui-states` | The diagram view has no loading state and no failed state. | `web/app.js:3215-3227` | M |
| `#ui-diagram-fold` | The scout prompt lacks two rules (channels, `depends_on` is not an arrow). | `.claude/agents/sysdiag-scout.md:66` | S |
| `#ui-diagram-grid` | The updater prompt omits the spacer and the one-cell rule. | `.claude/agents/sysdiag-updater.md:47` | S |
| `#ui-diagram-redraw` | The updater patches lines. Nothing tells it to rewrite the diagram. | `.claude/agents/sysdiag-updater.md:73` | S |
| `#ui-diagram-sync-trigger` | A start does not check changes made while the server was down. | `src/server.ts:1316`, `src/sysdiag-sync.ts:219` | S |
| `#ui-diagram-sync-verify` | A server exit in a run leaves a half-edited file. The failed mark is lost. | `src/sysdiag-sync.ts:220-318` | S |
| `#ui-flow` | In a narrow pane only the name cell has the tooltip. Removed cards keep titles. | `web/flow.js:301` | S |
| `#ui-flow-loop` | No `decided` to `proto` arrow. | `web/flow.js` (`loopHtml`), `src/cli.ts:975` | S |
| `#ui-flow-list` | The `postponed` tile and its filter count different sets (9 and 2 now). | `web/flow.js:16`, `src/fold.ts:304` | S |
| `#ui-measure-ref` | Only the fold panel reads a kill threshold. Stage and cost have no band. | `web/measure-panels.js:170,452,799` | M |
| `#ui-measure-gauges` | 4 gauge readers name missing cards. 6 metric criteria show grey. | `web/measure.js:90-98` | M |
| `#ui-measure-cost` | No outlier colour. Rows open no tickets or transcripts. | `web/measure-panels.js:278-355` | M |
| `#ui-measure-stage` | No 24-hour period. | `web/measure-panels.js:372` | S |
| `#ui-measure-fails` | No check output. A finding shows only area and severity. | `web/measure-panels.js:646`, `src/fails.ts` | M |
| `#ui-measure-fold` | The threshold card does not exist, so 100 ms is fixed in code. | `web/measure.js:464` | S |

### Not built (11)

| Card | Gap | Where | Size |
| --- | --- | --- | --- |
| `#ui-theme` | The page is always dark. No light values, no system setting. | `web/style.css:116` | M |
| `#ui-board-control-archived-list` | No Archived list, no Restore button, no route. | `web/board.js`, `src/board-routes.ts` | M |
| `#ui-board-plan-id` | The plan id is only the subtree id. | `src/plan.ts:288-315` | M |
| `#ui-measure-passes` | No passes-per-story gauge. | `web/measure.js:90-98` | M |
| `#map-root-titles` | A new map gets no top cards and no titles from the folder name. | `src/projects.ts` (`addProject`) | S |
| `#prod-agent-programs` | Only Claude Code runs agents. | `src/agent.ts:999-1101` | L |
| `#prod-run-elsewhere` | Chats and builds run only on this computer. | `src/run.ts`, `src/board-routes.ts` | L |
| `#prod-hosted` | No hosted map. The server refuses other computers. | `src/serve-guard.ts:44` | L |
| `#proj-dist` | No executable build. werk lists folders to find its own verbs. | `package.json`, `src/verbs.ts:36` | L |
| `#proj-channel` | No Homebrew formula. | repository root | M |
| `#proj-release` | No release run and no `.github/`. | repository root | M |

## Part 2: decisions of this session in the request queue (not cards yet)

| Request | State in code | Size |
| --- | --- | --- |
| r11: a view of all subagent logs with search and filters | Not built. Its form is open. | L |

r1 (close each tab but the assistant), r10 (no subagent output in the assistant chat), r15 (topic filter) and r17 (chat history in Flow) are met: `web/app.js:2055`, `web/assistant-view.js`, `web/topic-filter.js`, `web/chat-history.js`. r14 asks only for a card.

## Part 3: `#how` build rules (scope question open)

### Contradictions (21)

Ids `how-arch-*` show as `arch-*` below.

| Card | Gap | Where | Size |
| --- | --- | --- | --- |
| `#how-test-limit-fixed` | 8 tests set a 60 s limit of their own, so the guard test fails. | `src/replay-run.test.ts:101-174`, `src/run.test.ts:431` | S |
| `#how-test-no-external` | `test:live` runs the real `claude`. No harness refuses a start without the fake. | `package.json:19`, `src/permission.live.mjs` | M |
| `#how-test-store` | Browser specs share one server and project. Temporary folders stay. | `playwright.config.ts:24`, `src/test/harness.ts:8` | M |
| `#how-test-fake` | Two fakes. Rules match prompt text, not ordered steps per role. | `src/testing/fake-claude.ts`, `src/test/fake-claude.ts` | L |
| `#how-test-e2e-name` | Browser tests are `.spec.ts`, not `.e2e.ts`. | `e2e/`, `bunfig.toml` | S |
| `#how-typecheck` | `any` is allowed, indexed access is unchecked, `web/*.js` is not checked. | `tsconfig.json:9-16`, `biome.jsonc:43` | L |
| `#how-devex-docs` | Design documents exist outside the map. 1093 of 2016 card references in code name no card. | `docs/`, root `*.md`, `.context/map-rework/out/final/mapping.tsv` | M |
| `#how-stack` | No framework. | `web/app.js`, `package.json` | L |
| `#how-stack-api` | One read sends the whole map with bodies. | `src/server.ts:1193` | L |
| `#how-modules` | One route handler, one verb switch, very large files. | `src/server.ts`, `src/cli.ts`, `web/app.js` | L |
| `#how-verb-registry` | About 45 verbs are cases in one switch. | `src/cli.ts:818`, `src/verbs.ts` | L |
| `#how-arch-core-first`, `#how-arch-core` (2 cards) | The map log writer imports the board and follow-up code. | `src/log.ts:3-8,84-125` | M |
| `arch-streams` | Diagram and board writers share logs of other features. | `src/server.ts:1290`, `src/log.ts:99` | M |
| `arch-feature-folder` | Server code imports client files. No feature folders. | `src/fold.ts:2`, `src/agent.ts:15` | L |
| `arch-board-pipeline-apart` | The pipeline writes the board log and imports board routes. | `src/run.ts:43-45,184`, `src/build.ts:35` | L |
| `arch-cli-wire` | The command line writes the store directly. | `src/cli.ts:911`, `src/log.ts:57` | L |
| `arch-harness` | Claude flags and formats appear in many files. | `src/agent.ts`, `src/prototype.ts:508`, `src/build.ts:616` | L |
| `arch-runner` | No runner. Features check process ids. | `src/board-routes.ts:247`, `src/run.ts:579` | L |
| `arch-session-process` | A server stop stops each chat agent. Agents write files directly. | `src/server.ts:586`, `src/agent.ts:322` | L |
| `arch-event-names` | Event names have no feature prefix. | `src/types.ts:120-144` | L |

### Partly met (27)

| Cards | Gap | Where | Size |
| --- | --- | --- | --- |
| `#how-tests` | The two seams use two different fakes. | `src/test/fake-claude.ts` | with `#how-test-fake` |
| `#how-test-env` | The test run does not clean settings by family. No fresh `HOME`. | `src/test/setup.ts:22-46` | M |
| `#how-test-coverage` | 5 pure files are not in the list. | `src/test/pure-files.txt` | S |
| `#how-test-own-coverage` | `web/` files have tests in `src/`. | `src/test/coverage-gate.ts` | S |
| `#how-checks`, `#how-toolver` | No target installs locked dependencies. No hosted run. | `Makefile:34`, no `.github/` | S |
| `#how-lint` | The check does not check format. About 150 files differ. | `package.json`, `biome.jsonc` | S |
| `#how-ui-colour-roles` | Most roles have no light value. | `web/style.css` | M |
| `#how-dev-loop`, `#how-stack-layout` | No Vite, no React root, no output folder. | `src/server.ts:556`, `tsconfig.json:9` | L |
| `#how-stack-view-with-route` | 5 views set no page title. | `web/app.js:558-852` | S |
| `#how-runtime-serve-child` | No branch for a compiled executable. | `src/hot-reexec.ts:19` | S |
| `#how-devex`, `#how-devex-agents` | README and `AGENTS.md` are old or incomplete. `node src/cli.ts` fails on Node 25. | `README.md:6,83`, `AGENTS.md:14-23`, `src/ticket-subverbs.ts:42` | S |
| `#how-devex-tasks` | No target for `test:live` or a client build. | `Makefile` | S |
| `#how-cc-perms` | `node src/cli.ts accept` can skip the question. `make *` allows any makefile. | `.claude/settings.json:4-12` | S |
| `#how-cc-subagents` | Agents that werk starts by name are missing in other projects. | `src/mark-review.ts:84`, `src/sysdiag-sync.ts:166` | M |
| `arch-headless`, `arch-wire` | No single core interface. Map writes have no route. | `src/server.ts:1031`, `src/cli.ts:1255` | L |
| `arch-client`, `arch-web-ssr` | No headless client and no web renderer package. | `web/` | L |
| `arch-registry` | Only verbs register. Tabs, routes and panels are fixed lists. | `web/app.js:51`, `src/server.ts:41` | M |
| `arch-core-anywhere`, `arch-pipeline-worker` | No hosted core. The pipeline writes log files directly. | `src/serve-guard.ts:44`, `src/run.ts:184` | L |
| `arch-store`, `arch-identity`, `arch-local` | No ports. Actor values come from flags or fixed values. | `src/log.ts`, `src/cli.ts:482`, `src/pipeline.ts:253` | L |

### Not built (22)

| Cards | Where | Size |
| --- | --- | --- |
| `#how-ci` | no `.github/` | M |
| `#how-test-ui-principles` | `e2e/` | M |
| `#how-stack-react`, `#how-stack-islands`, `#how-stack-shared-ui`, `#how-stack-ui`, `#how-stack-ui-lint` | `package.json`, `web/`, `lint-rules/` | L |
| `arch-packages`, `arch-features`, `arch-experimental-leaf`, `arch-fitness`, `arch-fitness-strict` | one flat `src/`, no import check | L |
| `arch-ports`, `arch-contract`, `arch-harness-caps` | no port interfaces | L |
| `arch-own-harness`, `arch-own-harness-chat`, `arch-own-harness-api` | no own harness | L |
| `arch-cli-idle`, `arch-remote-write`, `arch-tokens` | `src/cli.ts`, `src/serve-guard.ts` | L |
| `arch-identity-loop-actor` | `src/board.ts:417` | S |

## Not verified (7)

| Card | Reason |
| --- | --- |
| `#prin-product`, `#prin-visual`, `#how-ui-bar` | A principle with no single code claim. |
| `#prin-gate` | Needs a check of each written rule against each state change. |
| `#how-ui-controls-whole` | Needs a browser. The header row does not wrap (`web/style.css:597,621`). |
| `#how-arch-core-entry` | A rule about a human decision. |
| `#how` | The root card has no body. |

## Card conflicts to decide

1. `#ui-board-plan-approve` and `#ui-board-plan-heldout` put the G2 box in two places.
2. `#ui-measure` sets one window for all gauges. `#ui-measure-gauges` gives each gauge its own window. The code follows the second.

## Server state

`.werk/research/serve-access.md` says that the server needs a restart to apply all of the access fix. This audit did not check the running server.
