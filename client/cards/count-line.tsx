// The rollup bar and the count line of a card page. See #ui-counts and #map-rollup.
// Status is a dot and a width of the bar; a mark is a ring. The bar and the line are one block.
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Dot, Ring } from "./marks";

export type Segment = { name: string; width: number };
export type CountItem = { shape: "dot" | "ring"; name: string; count: number };

const SEGMENT: Record<string, string> = {
  decided: "bg-status-decided",
  open: "bg-status-open",
  proto: "bg-status-proto",
  postponed:
    "bg-[repeating-linear-gradient(135deg,var(--mark-postponed)_0_3px,var(--border)_3px_6px)]",
};

/** The share of the bar for each part, as a percentage of its width. */
export function RollupBar({ segments }: { segments: Segment[] }) {
  return (
    <div
      data-part="bar"
      aria-hidden="true"
      className="mb-1 flex h-1.5 overflow-hidden rounded-full bg-surface-sunken"
    >
      {segments.map((segment) => (
        <span
          key={segment.name}
          data-seg={segment.name}
          className={cn("h-full", SEGMENT[segment.name])}
          style={{ width: `${segment.width.toFixed(2)}%` }}
        />
      ))}
    </div>
  );
}

/** The scope label, the total, then each number with its word, dots before rings. */
export function CountLine({ total, items }: { total: number; items: CountItem[] }) {
  return (
    <p
      data-part="count"
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted"
    >
      <span data-part="scope">this card and everything below it</span>
      <span>{`${total} ${total === 1 ? "card" : "cards"}`}</span>
      {items.map((item) => (
        <span key={item.name} className="inline-flex items-center gap-1">
          {item.shape === "dot" ? <Dot status={item.name} /> : <Ring mark={item.name} />}
          {`${item.count} ${item.name}`}
        </span>
      ))}
    </p>
  );
}

export function Counts({
  segments,
  total,
  items,
}: {
  segments: Segment[];
  total: number;
  items: CountItem[];
}): ReactNode {
  return (
    <div data-part="counts" className="mt-2">
      <RollupBar segments={segments} />
      <CountLine total={total} items={items} />
    </div>
  );
}
