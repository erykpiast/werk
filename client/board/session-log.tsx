// The live log of a building ticket, above its pass tabs: the summarised lines of the running pass's
// session. New lines pull the log down only while the person reads its end. See #ui-board-pipeline.
import { useLayoutEffect, useRef } from "react";
import type { TicketDetail } from "../../server/board/ticket-detail";

export function SessionLog({ lines }: { lines: NonNullable<TicketDetail["log"]> }) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scroll follows each new line
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, lines.at(-1)?.at, lines.at(-1)?.text]);
  return (
    <section data-part="live-log" aria-label="Live session log" className="grid min-w-0 gap-1">
      <h3 className="m-0 text-xs font-medium text-muted">Live log</h3>
      <ol
        ref={list}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling log must take focus for the keyboard
        tabIndex={0}
        aria-label="Session log lines"
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
        className="m-0 h-40 list-none overflow-y-auto rounded-md bg-surface-sunken p-2 font-mono text-xs"
      >
        {lines.length === 0 ? (
          <li data-part="live-log-empty" className="text-muted">
            No session line yet.
          </li>
        ) : (
          lines.map((line, n) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: log lines have no id, and they only append
              key={n}
              data-part="live-log-line"
              data-overseer={line.overseer ? "true" : "false"}
              className={`flex min-w-0 gap-2 ${line.overseer ? "text-mark-postponed" : ""}`}
            >
              <time dateTime={line.at} className="shrink-0 text-muted">
                {line.at}
              </time>
              <span className="min-w-0 truncate" title={line.text}>
                {line.text}
              </span>
            </li>
          ))
        )}
      </ol>
    </section>
  );
}
