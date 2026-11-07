// The icon before a card's title: its status, or its kind for a node that has no status.
// See #ui-marks. A presentational component: props in, markup out.
import { cn } from "../lib/utils";

export type IconKind = "open" | "proto" | "decided" | "option" | "source" | "excerpt";

const COLOUR: Record<IconKind, string> = {
  open: "text-status-open",
  proto: "text-status-proto",
  decided: "text-status-decided",
  option: "text-muted",
  source: "text-muted",
  excerpt: "text-muted",
};

const LABEL: Record<IconKind, string> = {
  open: "open",
  proto: "prototype",
  decided: "decided",
  option: "option",
  source: "source",
  excerpt: "excerpt",
};

function shape(kind: IconKind) {
  switch (kind) {
    case "open":
      return <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />;
    case "proto":
      return (
        <>
          <circle cx="8" cy="8" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
        </>
      );
    case "decided":
      return (
        <>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" />
          <path
            d="M5.2 8.2l1.9 1.9 3.7-3.9"
            fill="none"
            className="stroke-surface"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "option":
      return (
        <rect
          x="3"
          y="3"
          width="10"
          height="10"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
      );
    case "source":
      return <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />;
    case "excerpt":
      return <path d="M4 5h8M4 8h8M4 11h5" stroke="currentColor" strokeWidth="1.5" />;
  }
}

export function StatusIcon({ kind, className }: { kind: IconKind; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      role="img"
      aria-label={LABEL[kind]}
      data-icon={kind}
      className={cn("inline-block size-3.5 shrink-0 align-[-2px]", COLOUR[kind], className)}
    >
      {shape(kind)}
    </svg>
  );
}
