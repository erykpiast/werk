// The box that draws a card wherever it is drawn: the hero, a tile. See #ui-marks and #align-diff-look.
// The status is the icon inside, never the box. A stale card tints the box red, a postponed or paused
// card gets faint grey stripes, a proposal is blue, a pending removal is red.
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export type BoxProps = {
  as?: "div" | "header" | "a";
  href?: string;
  className?: string;
  /** The node's kind, for the page and the tests. */
  kind: string;
  /** The status of a card, or the kind of any other node. */
  edge: string;
  stale?: boolean;
  striped?: boolean;
  ghost?: boolean;
  pending?: "edit" | "removal";
  part?: string;
  children?: ReactNode;
};

const BASE = "block rounded-md border border-border px-3 py-2 text-fg";
const STRIPES =
  "bg-[repeating-linear-gradient(135deg,var(--mark-stripe)_0_6px,transparent_6px_12px)]";

export function Box({
  as = "div",
  href,
  className,
  kind,
  edge,
  stale,
  striped,
  ghost,
  pending,
  part,
  children,
}: BoxProps) {
  const classes = cn(
    BASE,
    stale && "bg-mark-stale-bg",
    striped && STRIPES,
    ghost && "border-mark-proposed bg-mark-proposed-bg",
    pending === "edit" && "border-mark-proposed",
    pending === "removal" && "border-mark-removal bg-mark-removal-bg",
    className,
  );
  const attrs = {
    "data-kind": kind,
    "data-edge": edge,
    ...(stale ? { "data-stale": "" } : {}),
    ...(striped ? { "data-striped": "" } : {}),
    ...(ghost ? { "data-ghost": "" } : {}),
    ...(pending === undefined ? {} : { "data-pending": pending }),
    ...(part === undefined ? {} : { "data-part": part }),
  };
  if (as === "a") {
    return (
      <a className={classes} href={href} {...attrs}>
        {children}
      </a>
    );
  }
  const Element = as;
  return (
    <Element className={classes} {...attrs}>
      {children}
    </Element>
  );
}
