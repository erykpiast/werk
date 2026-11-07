// A pending change drawn as marks inside the one card. See #align-diff-look and #map-proposal.
// An added word is blue, a removed word is red and struck, a kept word carries no mark.
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Html } from "./html";

/** One line cut around its changed words. */
export type Parts = { head: string; removed: string; added: string; tail: string };

/** A line of a diff block: all new, all removed, or kept words around a change. */
export type DiffLineProps = { added: string } | { removed: string } | { parts: Parts };

export type DiffBlockProps =
  | { tag: "kept"; html: string }
  | { tag: "new" | "removed" | "elaborated"; lines: DiffLineProps[] };

export function Ins({ children, block }: { children: ReactNode; block?: boolean }) {
  return (
    <ins
      data-change="added"
      className={cn("bg-mark-proposed-bg no-underline", block && "inline-block")}
    >
      {children}
    </ins>
  );
}

export function Del({ children }: { children: ReactNode }) {
  return (
    <del data-change="removed" className="text-mark-removal line-through">
      {children}
    </del>
  );
}

/** One line of text with only the changed words marked. */
export function Marked({ parts }: { parts: Parts }) {
  return (
    <>
      {parts.head}
      {parts.removed === "" ? null : <Del>{parts.removed}</Del>}
      {parts.added === "" ? null : <Ins>{parts.added}</Ins>}
      {parts.tail}
    </>
  );
}

/** A reason of a link that a proposal changes: the old reason struck and the new one marked. */
export function ReasonMark({ old, next }: { old: string; next: string }) {
  return (
    <>
      {old === "" ? null : <Del>{old}</Del>}
      {next === "" ? null : <Ins>{next}</Ins>}
    </>
  );
}

export function DiffLine({ line, block }: { line: DiffLineProps; block?: boolean }) {
  let content: ReactNode;
  if ("parts" in line) content = <Marked parts={line.parts} />;
  else if ("added" in line) content = <Ins block={block}>{line.added}</Ins>;
  else content = <Del>{line.removed}</Del>;
  return <div data-part="diff-line">{content}</div>;
}

export function DiffBlock(props: DiffBlockProps) {
  if (props.tag === "kept") {
    return <Html as="div" data-block="kept" className="space-y-1.5" html={props.html} />;
  }
  const added = props.tag === "new";
  return (
    <div data-block={props.tag === "new" ? "added" : props.tag}>
      {props.lines.map((line, index) => (
        // Lines keep their order within one render.
        // biome-ignore lint/suspicious/noArrayIndexKey: the order never changes within a render
        <DiffLine key={index} line={line} block={added} />
      ))}
    </div>
  );
}

/** The body of a card with the proposed operations drawn on it, block by block. */
export function BodyDiff({ blocks }: { blocks: DiffBlockProps[] }) {
  return (
    <>
      {blocks.map((block, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the order never changes within a render
        <DiffBlock key={index} {...block} />
      ))}
    </>
  );
}
