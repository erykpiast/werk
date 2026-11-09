// The hero box of the open card. See #ui-card-hero and #ui-marks.
// A row of tags, the title behind its status icon, the why, the body, and the counts. The actions
// host is an empty element that the card-actions island fills in the browser.
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Box, type BoxProps } from "./box";
import { Html } from "./html";
import { WhoLabel } from "./marks";
import { type IconKind, StatusIcon } from "./status-icon";
import { Tag } from "./tag";

const WAITS = "The work waits; the content still holds.";
const HEADING = ["text-lg", "text-base", "text-[15px]"];

export type HeroProps = {
  box: Pick<BoxProps, "kind" | "edge" | "stale" | "striped" | "ghost" | "pending">;
  icon: IconKind;
  id: string;
  kind: string;
  status: string;
  stale: boolean;
  postponed: boolean;
  paused: boolean;
  proposed: boolean;
  unchallenged: boolean;
  who: string;
  /** Shrinks the title: 0 is the top card, 2 is the third level and every level below. */
  depth: number;
  /** Inline HTML of the title, or the title with its pending change drawn on it. */
  titleHtml: string;
  whyHtml: string;
  bodyHtml: string;
  actions?: ReactNode;
  /** The empty element the subtree-run island mounts into. */
  runHost?: ReactNode;
  counts?: ReactNode;
};

/** The empty element the card-actions island mounts into. The attributes say what the card allows. */
export function ActionsHost({ attrs }: { attrs: Record<string, string> }) {
  return <div {...attrs} />;
}

export function Hero(props: HeroProps) {
  const removal = props.box.pending === "removal";
  return (
    <Box as="header" part="hero" className="relative mb-4 px-3.5 py-3" {...props.box}>
      {props.actions}
      <div data-part="tags" className="mb-2 flex flex-wrap items-center gap-1.5 pr-20">
        <Tag name="id" copy={props.id}>
          {props.id}
        </Tag>
        <Tag name="kind">{props.kind}</Tag>
        <Tag name="status">{props.status}</Tag>
        {props.stale ? <Tag name="stale">stale</Tag> : null}
        {props.postponed ? (
          <Tag name="postponed" title={WAITS}>
            postponed
          </Tag>
        ) : null}
        {props.paused ? (
          <Tag name="paused" title={WAITS}>
            paused
          </Tag>
        ) : null}
        {props.proposed ? (
          <Tag name="proposed" tone={removal ? "proposed-removal" : undefined}>
            proposed
          </Tag>
        ) : null}
        {props.unchallenged ? <Tag name="unchallenged">no option weighed</Tag> : null}
        <WhoLabel who={props.who} unchallenged={props.unchallenged} />
      </div>
      <h1
        data-depth={props.depth}
        className={cn("flex items-start gap-2 font-semibold", HEADING[props.depth])}
      >
        <StatusIcon kind={props.icon} className="mt-[5px]" />
        <Html className="min-w-0" html={props.titleHtml} />
      </h1>
      <Html as="div" data-part="why" className="mt-1 space-y-1.5" html={props.whyHtml} />
      {props.bodyHtml === "" ? null : (
        <Html as="div" data-part="body" className="mt-2 space-y-1.5" html={props.bodyHtml} />
      )}
      {props.runHost}
      {props.counts}
    </Box>
  );
}
