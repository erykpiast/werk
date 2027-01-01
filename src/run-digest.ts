/** #build-run-digest: writes the digest of a run to its file and to the board. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, readBoard } from './board.ts'
import type { Ticket } from './board.ts'
import type { ReviewOutcome } from './card-review.ts'
import { digestOf } from './digest.ts'
import type { Digest } from './digest.ts'
import { foldPasses, readPipeline } from './pipeline.ts'
import { dependentsOf, lastHeldout } from './run-state.ts'

export function writeDigest(
  cwd: string,
  o: { run: string; tickets: Ticket[]; boardPath: string; pipelinePath: string; review?: ReviewOutcome },
): Digest {
  const events = readBoard(o.boardPath)
  const d = digestOf({
    run: o.run,
    review: o.review,
    tickets: o.tickets,
    events,
    passes: foldPasses(readPipeline(o.pipelinePath)),
    heldout: lastHeldout(events, o.tickets),
    behind: (id) => dependentsOf(o.tickets, id).filter((x) => o.tickets.find((t) => t.id === x)?.column !== 'done'),
  })
  mkdirSync(join(cwd, '.werk', 'runs'), { recursive: true })
  writeFileSync(join(cwd, '.werk', 'runs', `${o.run.replace(/[^A-Za-z0-9_.-]+/g, '-')}-digest.md`), d.text)
  appendBoard('run.digest', { run: o.run, ...d }, { path: o.boardPath })
  return d
}
