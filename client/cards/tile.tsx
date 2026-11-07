// A sub-card or option tile: one link that shows enough to rank a branch. See #ui-subcards and #ui-marks.
// Nothing inside the tile is a link. The title and the id stay on one line and carry their full text
// in the title attribute, so a long title cannot make the tile taller.
import { cn } from "../lib/utils";
import { Box, type BoxProps } from "./box";
import { Html } from "./html";
import { WhoLabel } from "./marks";
import { type IconKind, StatusIcon } from "./status-icon";

const MARK_TONE: Record<string, string> = {
  stale: "text-mark-stale",
  postponed: "text-mark-postponed",
  paused: "text-mark-postponed",
  proposed: "text-mark-proposed",
};

export type TileProps = {
  href: string;
  box: Pick<BoxProps, "kind" | "edge" | "stale" | "striped" | "ghost" | "pending">;
  icon: IconKind;
  id: string;
  /** The title as inline HTML, so a backtick span reads as code. */
  titleHtml: string;
  /** The title as plain text, for the title attribute. */
  titleText: string;
  /** The why line as inline HTML: a link shows as its text. */
  whyHtml: string;
  below: number;
  evidence: number;
  who: string;
  unchallenged: boolean;
  marks: string[];
};

export function Tile(props: TileProps) {
  return (
    <Box
      as="a"
      href={props.href}
      className="tile flex min-w-0 flex-col gap-1 no-underline!"
      {...props.box}
    >
      <span data-part="tile-title" className="flex min-w-0 items-center gap-1.5 font-medium">
        <StatusIcon kind={props.icon} />
        <Html className="min-w-0 truncate" title={props.titleText} html={props.titleHtml} />
      </span>
      <Html data-part="tile-why" className="text-muted" html={props.whyHtml} />
      <span
        data-part="tile-meta"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted"
      >
        <span data-part="id" className="max-w-32 truncate font-mono" title={props.id}>
          {props.id}
        </span>
        <span data-part="below">{`${props.below} below`}</span>
        <span data-part="evidence">{`${props.evidence} evidence`}</span>
        <WhoLabel who={props.who} unchallenged={props.unchallenged} />
        {props.marks.map((mark) => (
          <span key={mark} data-part="mark" className={cn(MARK_TONE[mark])}>
            {mark}
          </span>
        ))}
      </span>
    </Box>
  );
}

/** Tiles fill as many columns as fit. */
export function TileGrid({ tiles }: { tiles: TileProps[] }) {
  return (
    <div
      data-part="tiles"
      className="grid grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] gap-2"
    >
      {tiles.map((tile) => (
        <Tile key={tile.id} {...tile} />
      ))}
    </div>
  );
}

/** A section of tiles under a heading that gives their count. */
export function TileSection({
  part,
  heading,
  tiles,
}: {
  part: string;
  heading: string;
  tiles: TileProps[];
}) {
  return (
    <section data-part={part}>
      <h2 className="mb-2 mt-4 text-[13px] font-semibold">{heading}</h2>
      <TileGrid tiles={tiles} />
    </section>
  );
}
