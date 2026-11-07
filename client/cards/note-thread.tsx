// The thread of notes at the end of a card page. See #ui-card-page and #map-ghost-thread.
// A marker shows where a re-proposed id begins; notes before it read as about earlier words.
import { cn } from "../lib/utils";
import { Html } from "./html";

export type NoteItem =
  | { kind: "marker" }
  | { kind: "note"; by: string; earlier: boolean; html: string };

export function NoteSection({ items }: { items: NoteItem[] }) {
  return (
    <section data-part="notes">
      <h2 className="mb-1 mt-4 text-[13px] font-semibold">Notes</h2>
      <ul className="grid gap-1.5 p-0">
        {items.map((item, index) =>
          item.kind === "marker" ? (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the thread keeps its log order
              key={index}
              data-part="marker"
              className="list-none border-t border-dashed border-mark-proposed pt-1 text-xs text-mark-proposed"
            >
              Proposed again from here; the notes above are about earlier words.
            </li>
          ) : (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the thread keeps its log order
              key={index}
              data-part="note"
              data-by={item.by}
              {...(item.earlier ? { "data-earlier": "" } : {})}
              className={cn(
                "list-none rounded-md border border-border px-2.5 py-1.5",
                item.earlier && "opacity-60",
              )}
            >
              <span data-part="note-by" className="text-xs font-medium text-muted">
                {item.by === "agent" ? "Agent" : "You"}
              </span>
              <Html as="div" data-part="note-text" className="space-y-1.5" html={item.html} />
            </li>
          ),
        )}
      </ul>
    </section>
  );
}
