// One kill criterion as two lines. See #ui-kill-rows and #map-kill.
// Line 1: the state ring, the state chip, the trigger chip, and the fallback link on the right.
// Line 2: the criterion in plain words. Fired is red, unmonitored grey, monitored neutral.
import { cn } from "../lib/utils";
import { Html } from "./html";
import { Ring } from "./marks";

export type KillRowProps = {
  /** The row's state: monitored, unmonitored, fired, or none and suggested for a card with no criterion. */
  state: string;
  /** The ring at the left edge; absent on a row that is not a criterion. */
  ring?: string;
  stateChip?: string;
  trigger: string;
  fallback?: { href: string; titleHtml: string; titleText: string };
  text?: string;
  fields?: { label: string; value: string }[];
  detail?: string;
  /** A row that offers nothing to click: a dashed border. */
  dashed?: boolean;
};

const CHIP = "rounded-full border border-border px-2 text-xs leading-5";

const STATE_TONE: Record<string, string> = {
  fired: "border-mark-stale text-mark-stale",
  unmonitored: "text-mark-postponed",
};

export function KillRow(props: KillRowProps) {
  return (
    <li
      data-part="kill-row"
      data-state={props.state}
      {...(props.dashed ? { "data-dashed": "" } : {})}
      className={cn(
        "list-none rounded-md border border-border px-3 py-1.5",
        props.dashed && "border-dashed",
        props.state === "fired" && "border-mark-stale bg-mark-stale-bg",
      )}
    >
      <div data-line="1" className="flex min-w-0 items-center gap-2">
        {props.ring === undefined ? null : <Ring mark={props.ring} />}
        {props.stateChip === undefined ? null : (
          <span data-part="state-chip" className={cn(CHIP, STATE_TONE[props.state])}>
            {props.stateChip}
          </span>
        )}
        <span data-part="trigger-chip" className={cn(CHIP, "text-muted")}>
          {props.trigger}
        </span>
        {props.fallback === undefined ? null : (
          <a
            data-part="fallback"
            href={props.fallback.href}
            title={`falls back to ${props.fallback.titleText}`}
            className="ml-auto min-w-0 truncate"
          >
            {"falls back to "}
            <Html html={props.fallback.titleHtml} />
          </a>
        )}
      </div>
      <div data-line="2" className="mt-0.5 text-muted">
        {props.text}
        {props.fields?.map((f) => (
          <span key={f.label} data-part="field" className="mr-3">
            <b className="font-medium text-fg">{f.label}</b>
            {` ${f.value}`}
          </span>
        ))}
        {props.detail === undefined ? null : ` ${props.detail}`}
      </div>
    </li>
  );
}

/** The kill criteria section after the hero: a heading over one row per criterion. */
export function KillSection({ rows }: { rows: KillRowProps[] }) {
  return (
    <section data-part="kill">
      <h2 className="mb-2 mt-4 text-[13px] font-semibold">Kill criteria</h2>
      <ul className="grid gap-1.5 p-0">
        {rows.map((row, index) => (
          // A row has no id of its own: criteria keep their recorded order.
          // biome-ignore lint/suspicious/noArrayIndexKey: the order never changes within a render
          <KillRow key={index} {...row} />
        ))}
      </ul>
    </section>
  );
}
