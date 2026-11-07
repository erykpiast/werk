// A tag: one short label in a pill. It stays on one line, and its full text is the title attribute.
// See #ui-card-hero and #how-ui-text-fits.
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

const TONE: Record<string, string> = {
  stale: "border-mark-stale text-mark-stale",
  postponed: "border-transparent bg-border text-muted",
  paused: "border-transparent bg-border text-muted",
  proposed: "border-mark-proposed text-mark-proposed",
  "proposed-removal": "border-mark-removal bg-mark-removal-bg text-mark-removal",
};

export type TagProps = {
  /** The name the page and the tests find the tag by. */
  name: string;
  children: string;
  /** A longer explanation; the tag's own text when absent. */
  title?: string;
  /** Makes the tag a button that copies this text on a click. */
  copy?: string;
  /** Picks the colours when the name alone does not. */
  tone?: string;
};

export function Tag({ name, children, title, copy, tone }: TagProps): ReactNode {
  const className = cn(
    "inline-block max-w-64 truncate rounded-full border border-border px-2 text-xs leading-5",
    TONE[tone ?? name],
    copy !== undefined && "cursor-pointer font-mono",
  );
  if (copy !== undefined) {
    return (
      <button
        type="button"
        data-tag={name}
        data-copy={copy}
        title={`Copy ${copy}`}
        className={className}
      >
        {children}
      </button>
    );
  }
  return (
    <span data-tag={name} title={title ?? children} className={className}>
      {children}
    </span>
  );
}
