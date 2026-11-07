// The parts of the left pane's header: the breadcrumbs of row 1, and the counts and the search of
// row 2. See #ui-crumbs, #ui-counts, #ui-search and #ui-layout.
import { Fragment, type KeyboardEvent, useState } from "react";
import {
  type Count,
  countsOf,
  type HeaderIndex,
  type IndexNode,
  pathTo,
  type Segment,
  search,
  visibleSegments,
} from "./header-index";
import { cn } from "./lib/utils";
import { HOME, pathOf } from "./place";
import { Input } from "./ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";

const KIND_COLOUR: Record<string, string> = {
  option: "bg-kind-option",
  source: "bg-kind-source",
  excerpt: "bg-kind-excerpt",
};
const STATUS_COLOUR: Record<string, string> = {
  open: "bg-status-open",
  proto: "bg-status-proto",
  decided: "bg-status-decided",
};

/** The dot of a node: the status colour, red when stale, split with grey when postponed. */
export function Dot({ node }: { node: IndexNode }) {
  const base =
    node.kind === "card"
      ? (STATUS_COLOUR[node.status] ?? "bg-mark-postponed")
      : KIND_COLOUR[node.kind];
  const colour = node.stale ? "bg-mark-stale" : base;
  return (
    <span
      data-part="dot"
      data-split={node.postponed ? "true" : undefined}
      className={cn("inline-block size-2.5 shrink-0 rounded-full", colour)}
      style={
        node.postponed
          ? {
              backgroundImage:
                "linear-gradient(135deg, transparent 50%, var(--mark-postponed) 50%)",
            }
          : undefined
      }
    />
  );
}

function label(segment: Segment): string {
  return segment.kind === "home" ? "Home" : segment.title;
}

function hrefOf(segment: Segment): string {
  return segment.kind === "home" ? pathOf(HOME) : pathOf({ kind: "card", id: segment.id });
}

function Crumb({ segment, last, full }: { segment: Segment; last: boolean; full?: boolean }) {
  const width = full ? "max-w-[24rem]" : "max-w-[10rem]";
  if (last) {
    return (
      <strong
        data-part="scope-card"
        aria-current="page"
        title={label(segment)}
        className={cn("truncate font-semibold", width)}
      >
        {label(segment)}
      </strong>
    );
  }
  return (
    <a
      href={hrefOf(segment)}
      data-part="crumb"
      title={label(segment)}
      className={cn("truncate text-muted hover:underline", width)}
    >
      {label(segment)}
    </a>
  );
}

function Separator() {
  return (
    <span aria-hidden className="text-muted">
      /
    </span>
  );
}

/** The breadcrumbs: one line, with the full path in an overlay under the line on hover. */
export function Crumbs(props: { index: HeaderIndex; card: string | undefined; wide: boolean }) {
  const [over, setOver] = useState(false);
  const path = pathTo(props.index.nodes, props.card);
  const { shown, hidden } = visibleSegments(path, props.wide);
  const line = (segments: Segment[], full: boolean) =>
    segments.map((segment, i) => (
      <Fragment key={segment.kind === "home" ? "home" : segment.id}>
        {i > 0 ? <Separator /> : null}
        <Crumb segment={segment} last={segment === path.at(-1)} full={full} />
      </Fragment>
    ));
  return (
    // The wrapper holds the line and the overlay, so the pointer can move from one into the other.
    // biome-ignore lint/a11y/noStaticElementInteractions: the hover only shows the full path
    <div
      data-part="crumbs"
      className="relative min-w-0 flex-1"
      onMouseEnter={() => setOver(true)}
      onMouseLeave={() => setOver(false)}
    >
      <nav
        aria-label="Scope"
        className="flex h-10 min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-sm"
      >
        {hidden ? (
          <>
            <Crumb segment={path[0] as Segment} last={false} />
            <Separator />
            <span data-part="crumb-ellipsis" className="shrink-0 text-muted">
              …
            </span>
            <Separator />
          </>
        ) : null}
        {line(shown, false)}
      </nav>
      {over && path.length > 2 ? (
        <div
          data-part="crumbs-overlay"
          className="absolute top-full left-0 z-30 flex max-w-full flex-wrap items-center gap-2 rounded-b-md border border-border bg-surface px-3 py-2 text-sm shadow-sm"
        >
          {line(path, true)}
        </div>
      ) : null}
    </div>
  );
}

const COUNT_STYLE: Record<Count["key"], string> = {
  cards: "font-semibold",
  open: "bg-status-open",
  proto: "bg-status-proto",
  decided: "bg-status-decided",
  unchallenged: "border-mark-unchallenged",
  stale: "border-mark-stale",
  postponed: "border-mark-postponed",
};
const DOTS = new Set<Count["key"]>(["open", "proto", "decided"]);

/** The counts strip: the total, dots for status, rings for marks, bare numbers with hover titles. */
export function Counts({ index, card }: { index: HeaderIndex; card: string | undefined }) {
  const rows = countsOf(index.counts[card ?? "what"]);
  if (rows.length === 0) return <div data-part="counts" />;
  return (
    <div data-part="counts" className="flex shrink-0 items-center gap-3 text-xs text-fg">
      {rows.map((row) => (
        <span
          key={row.key}
          data-count={row.key}
          title={row.title}
          className="flex items-center gap-1"
        >
          {row.key === "cards" ? null : DOTS.has(row.key) ? (
            <span className={cn("inline-block size-2.5 rounded-full", COUNT_STYLE[row.key])} />
          ) : (
            <span
              className={cn("inline-block size-2.5 rounded-full border-2", COUNT_STYLE[row.key])}
            />
          )}
          <span className={row.key === "cards" ? "font-semibold" : undefined}>{row.n}</span>
        </span>
      ))}
    </div>
  );
}

/** The search box: opens any node by its id or its words. */
export function Search({ index, onOpen }: { index: HeaderIndex; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const results = search(index.nodes, query);

  function clear() {
    setQuery("");
    setSelected(0);
    setDismissed(false);
  }

  function open(id: string) {
    clear();
    onOpen(id);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" && results.length > 0) {
      event.preventDefault();
      setSelected((selected + 1) % results.length);
    } else if (event.key === "ArrowUp" && results.length > 0) {
      event.preventDefault();
      setSelected((selected - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      const row = results[selected];
      if (row) open(row.id);
    } else if (event.key === "Escape") {
      clear();
    }
  }

  return (
    <Popover open={results.length > 0 && !dismissed} onOpenChange={(next) => setDismissed(!next)}>
      <PopoverAnchor asChild>
        <div data-part="search" className="ml-auto min-w-0 max-w-72 flex-1 basis-40">
          <Input
            type="search"
            role="combobox"
            aria-label="Search the map"
            aria-expanded={results.length > 0}
            aria-controls="search-results"
            placeholder="Search by id or words"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
              setDismissed(false);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        id="search-results"
        role="listbox"
        align="end"
        className="w-[28rem] max-w-[calc(100vw-2rem)] p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          // A click in the box itself keeps the list open.
          if ((event.target as Element).closest('[data-part="search"]')) event.preventDefault();
        }}
      >
        {results.map((node, i) => (
          <div
            key={node.id}
            role="option"
            tabIndex={-1}
            aria-selected={i === selected}
            data-result={node.id}
            data-selected={i === selected ? "true" : undefined}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5",
              i === selected && "bg-hover",
            )}
            onMouseEnter={() => setSelected(i)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open(node.id)}
            onKeyDown={undefined}
          >
            <Dot node={node} />
            <span title={node.title} className="min-w-0 flex-1 truncate">
              {node.title}
            </span>
            <code className="shrink-0 font-mono text-xs text-muted">{node.id}</code>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
