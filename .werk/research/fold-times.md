# Fold-time file

## Cause of the growth

- `foldLog` (`src/fold-time.ts`) adds one line for each full fold of the log. A line has about 84 bytes.
- Only `/api/measure` reads the file. `web/measure.js` draws it.
- Two sources give 89% of the lines: `/api/mark-review` (487,000) and `/api/subtree/build` (323,000).
- The server checks the review state each 2 seconds. It folds the log even when the reviewer process is not alive. `.werk/mark-review.json` from 2026-12-27 names a reviewer.
- The browser reads `/api/subtree/build` each few seconds. One request folds the log two times.
- A busy hour has up to 6,700 lines.
- 91 old lines have a `lines` field in place of `events`. No reader shows them.

## Rule

- Each past hour becomes one summary: `n`, median `events`, median `ms`, `p95`, `max`, `via: "summary"`.
- A fold slower than 250 ms keeps its full line. The summary does not count it.
- The lines of the current hour stay. A line that the parser cannot read stays.
- A summary drops the exact time and the `via` of each fold.
- werk compacts the file each time it grows past 1 MB, 2 MB, and so on.

## Result

- Size: 76.6 MB (908,292 lines) to 1.25 MB (14,551 lines).
- No fold above 250 ms is lost.
- Git commit `568a76e8` holds the old data. The newest lines, which no commit holds, are in `/tmp/werk-foldc.12078/orig/fold-times.jsonl` until the system cleans `/tmp`.
- Git history does not change. It keeps the large blobs.

## Readers

`web/measure.js` changed. A median over summaries and slow folds must weigh each summary by `n` (`web/fold-stats.js`). Without the weight, the slow lines pull the median up.

## Open

- The check for a live reviewer can run before the fold. This removes about half of the new lines and the CPU time.
- Git tracks `.werk/fold-times.jsonl`, and `.gitignore` also lists it. `git rm --cached` removes it from the next commits.

## Polls that folded the log (2026-12-30)

| Trigger | Interval | Purpose | Result |
| --- | --- | --- | --- |
| Server review timer (`src/server.ts`) | 2 s | see that the card reviewer ended | Needed. It folds only for a live reviewer, and only after the log changes. |
| Board page timer (`web/board.js`, `/api/board`) | 5 s | stop the dot of a dead builder, read the run view again | Needed. It folds only after the log changes. |

- The other timers do not fold: map queue 1 s, board log 400 ms, page clocks.
- The routes `/api/subtree/build`, `/api/mark-review` and `/api/measure` use `foldUnchanged`. It gives the last fold while the log keeps its size and time, and records nothing.
- Idle open page, scratch server, folds in 60 s. Map view: 30 before, 0 after. Board view: 42 before, 0 after.
- The live server keeps its old review timer and board closures until a restart.

## Still open

- `#map-fold-replay` says that every read replays the log. The polled reads now reuse a fold. The card needs this exception.
- `web/measure.js` reads the threshold from `#pr-log-snapshot`. That card is now part of `#map-fold-replay`, and its criterion is `manual`. So the fold gauge does not show, and the panel uses 100 ms.
- `src/test-limit.test.ts` fails on `src/run.test.ts:272`. This change does not touch that file.

## Data for the expected value

- Daily median since 2026-12-14: 29 to 54 ms, at 4,400 to 11,900 events.
- Highest daily median of all days: 83 ms, at 14,200 events (2026-10-26).
- Single slow folds reach 1 to 7 s on busy days.

## Fold gauge (2026-12-30)

- Fixed: the gauge and the panel read `#map-fold-replay` (`web/fold-stats.js`). Its metric criterion is `> 100 ms` over 30 days. The panel heading links to `#ui-measure-fold`.
- `src/fold-stats.test.ts` reads the tracked map log. It fails when one of these cards is missing. Commit `.werk/log.jsonl` with this change: the metric criterion is new.
- Still broken: other gauges and panel links in `web/measure.js` name removed cards (for example `#vi-prop` and `#vi-flow-ms-cost`).
