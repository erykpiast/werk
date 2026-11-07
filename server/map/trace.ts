// The trace of a mark. See #map-trace: the change, its reason and date, the text typed with it,
// and the link with its reason. A paused trace names the cards between instead of one link.
// The marks list and the card page print the same trace.
import type { StaleMark } from "./marks";
import type { PausedMark } from "./pause";

/** The first line of a trace: the kind of mark, where it comes from, its reason and its date. */
export function traceHeader(mark: StaleMark | PausedMark): string {
  const kind = mark.kind === "paused" ? "PAUSED" : "STALE";
  return `${kind} from #${mark.origin}, ${mark.reason}, ${mark.date}`;
}

/** The link line of a stale trace: the card, the card it passed over, and the reason on the link. */
export function traceLink(mark: StaleMark): string {
  const { link } = mark;
  const arrow = `${link.from} -> ${link.to}`;
  return link.type === "refines" ? `${arrow} (refines)` : `${arrow}: ${link.why}`;
}

/** The whole trace: header, the text typed with the change when there is one, then the link or the path. */
export function traceLines(mark: StaleMark | PausedMark): string[] {
  const lines = [traceHeader(mark)];
  if (mark.why.trim() !== "") lines.push(`  ${mark.why}`);
  if (mark.kind === "paused") {
    if (mark.via.length > 0) {
      lines.push(`  via ${mark.via.join(", ")} (nearest to ${mark.origin} first)`);
    }
    lines.push(`  last hop: ${mark.lastHop}`);
  } else {
    lines.push(`  ${traceLink(mark)}`);
  }
  return lines;
}
