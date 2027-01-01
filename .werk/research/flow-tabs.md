# Flow tabs (topic t17)

## Addresses
- `/flow`, `/flow/<card>`: Home. `/flow/subtrees`, `/flow/cards`, `/flow/agents`: the other tabs.
- Tabs keep the card scope in `?scope=`. Filters: `depth`; `filter`, `q`, `sort`, `dir`; `state`, `q`, `all`, `log`.
- Module: `web/flow-route.js` (pure, test `src/flow-route.test.ts`). The server needs no change.

## Choices
- Every part stays. Tiles and loop: Home. Tables: their tabs. The scope line: every tab.
- Cards, status, mark tiles and loop boxes open Cards. "median to decide" and "cross-tree deps" open Subtrees.
- No tile opens Agents. The tab bar does.
- A tab click and the header "Flow" button restore the last filters of the tab (until reload).
- A search key replaces the address. Each other choice adds a Back step.
- The open chat log is in the address too.

## Cards
- Waiting for accept: #ui-flow-tabs, #ui-flow-tabs-address, amends of #ui-routes and #ui-flow-list.
- The accepted text of #ui-routes and #ui-flow-list conflicts until then.

## Checks
- typecheck and lint pass. 29 browser tests pass (Flow, map, states, measure). Screenshots read at 1400 and 820 px.
- Unit suite in a copy: 2703 pass, 3 fail. 2 need the live map log. 1 is `run.test.ts:272` (not from this change).
- Coverage gate: not run to the end. `web/flow-route.js` has 100% lines.
- Work copy: /tmp/werk-flowtabs.g5eEB7 (safe to delete).
