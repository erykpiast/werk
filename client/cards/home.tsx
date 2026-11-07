// The home: the requirements and the build rules in two equal columns. See #ui-home.
// A column is the root box, drawn as on a card page, over its children as tiles.
import type { ReactNode } from "react";
import { Box, type BoxProps } from "./box";
import { Html } from "./html";
import { type IconKind, StatusIcon } from "./status-icon";
import { TileGrid, type TileProps } from "./tile";

export type HomeColumnProps = {
  /** The top card's id: what or how. */
  root: string;
  /** Absent when the map holds no such card. */
  card?: {
    box: Pick<BoxProps, "kind" | "edge" | "stale" | "striped" | "ghost" | "pending">;
    icon: IconKind;
    href: string;
    titleHtml: string;
    titleText: string;
    whyHtml: string;
    cards: number;
    counts?: ReactNode;
  };
  tiles: TileProps[];
};

export function HomeColumn({ root, card, tiles }: HomeColumnProps) {
  return (
    <section data-root={root} className="grid min-w-0 content-start gap-2">
      {card === undefined ? (
        <p data-part="empty" className="text-muted">{`No ${root} card yet.`}</p>
      ) : (
        <Box part="root" className="px-3.5 py-3" {...card.box}>
          <h2 className="m-0 flex items-start gap-2 text-base font-semibold">
            <StatusIcon kind={card.icon} className="mt-[5px]" />
            <a href={card.href} title={card.titleText} className="min-w-0">
              <Html html={card.titleHtml} />
            </a>
          </h2>
          <Html as="div" data-part="why" className="mt-1 space-y-1.5" html={card.whyHtml} />
          {card.counts ?? (
            <p data-part="count" className="mt-1 text-sm text-muted">
              {`${card.cards} ${card.cards === 1 ? "card" : "cards"}`}
            </p>
          )}
        </Box>
      )}
      {tiles.length === 0 ? (
        card === undefined ? null : (
          <p
            data-part="empty-children"
            className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted"
          >
            Nothing is under this card yet. Ask the agent in the chat to add the first card here.
          </p>
        )
      ) : (
        <TileGrid tiles={tiles} />
      )}
    </section>
  );
}

export function Home({ columns }: { columns: HomeColumnProps[] }) {
  return (
    <div data-view="home" className="grid grid-cols-2 gap-6">
      {columns.map((column) => (
        <HomeColumn key={column.root} {...column} />
      ))}
    </div>
  );
}
