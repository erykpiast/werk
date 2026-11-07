// The explanations of a card's marks, before its depends_on lists. See #ui-card-links and #map-trace.
// One line for each stale or postponed target, then one trace block for each mark of the card.
import { Html } from "./html";

export type TargetMark = {
  id: string;
  href: string;
  /** What the target reads, when it was not reopened directly. */
  reads: string;
  /** The reopen behind the target's mark. */
  change?: { reason: string; date: string; whyHtml: string };
};

export type TraceBlock = { kind: string; text: string };

function Target({ mark }: { mark: TargetMark }) {
  const id = (
    <a href={mark.href} className="font-mono">
      {`#${mark.id}`}
    </a>
  );
  return (
    <li data-part="target-mark" data-target={mark.id} className="list-none break-words">
      {id}
      {mark.change === undefined ? (
        <>
          {` reads ${mark.reads}; it was not reopened directly. `}
          <a href={mark.href}>Trace the chain</a>
        </>
      ) : (
        <>
          {` reopened as ${mark.change.reason}, ${mark.change.date}`}
          {mark.change.whyHtml === "" ? null : (
            <>
              {": "}
              <Html html={mark.change.whyHtml} />
            </>
          )}
        </>
      )}
    </li>
  );
}

export function MarkSection({ targets, traces }: { targets: TargetMark[]; traces: TraceBlock[] }) {
  return (
    <section data-part="marks">
      <h2 className="mb-1 mt-4 text-[13px] font-semibold">Marks</h2>
      {targets.length === 0 ? null : (
        <ul className="grid gap-0.5 p-0">
          {targets.map((mark) => (
            <Target key={mark.id} mark={mark} />
          ))}
        </ul>
      )}
      {traces.map((trace) => (
        <pre
          key={trace.kind + trace.text}
          data-part="trace"
          data-mark={trace.kind}
          className="mt-1.5 whitespace-pre-wrap break-words rounded-md border border-border bg-surface-sunken px-2.5 py-1.5 font-mono text-xs"
        >
          {trace.text}
        </pre>
      ))}
    </section>
  );
}
