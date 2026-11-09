// Runs the run review: one session of the run-review role that reworks the cards the run proposed.
// See #build-run-review and #pipe-agent-runner. The session never accepts a card; an accept that
// carries its session tag ends it, and its result is dropped.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { replyText, runAgent } from "../agent/runner";
import { LOG_FILE, type MapStore } from "../map/store";
import {
  acceptedBy,
  type ProposedCard,
  parseReview,
  type ReviewGroup,
  reviewPrompt,
} from "./run-review";

/** How often the log is read for an accept that carries the session tag, in milliseconds. */
const WATCH_MS = 250;

export type ReviewOutcome = {
  /** The grouped result, or undefined when the review was ended by its own accept or gave none. */
  groups?: ReviewGroup[];
  /** True when an accept with the session's tag ended the session. */
  ended: boolean;
};

/** Reviews the cards of a run. A run with no proposed card starts no session. */
export async function reviewRun(
  map: MapStore,
  run: string,
  cardIds: string[],
): Promise<ReviewOutcome | undefined> {
  if (cardIds.length === 0) return undefined;
  const { nodes } = map.read().map;
  const cards: ProposedCard[] = cardIds.map((id) => {
    const node = nodes.get(id);
    return { id, title: node?.title ?? id, ...(node?.parent ? { parent: node.parent } : {}) };
  });
  const logPath = join(map.dir, LOG_FILE);

  let reply: string | undefined;
  let ended = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    await runAgent({
      role: "run-review",
      cwd: dirname(map.dir),
      prompt: reviewPrompt(cards),
      run,
      mapDir: map.dir,
      map: {
        cards: [...nodes.values()]
          .filter((node) => node.kind === "card")
          .map(({ id, title, status, parent, ghost }) => ({ id, title, status, parent, ghost })),
      },
      onStart(agent, session) {
        timer = setInterval(() => {
          if (ended || !existsSync(logPath)) return;
          if (acceptedBy(readFileSync(logPath, "utf8"), session)) {
            ended = true;
            agent.stop();
          }
        }, WATCH_MS);
      },
      onLine(line) {
        reply = replyText(line) ?? reply;
      },
    });
  } catch {
    return { ended };
  } finally {
    clearInterval(timer);
  }
  if (ended) return { ended: true };
  const groups = parseReview(reply);
  return groups ? { groups, ended: false } : { ended: false };
}
