// The card text on a page: the shared Markdown renderer with the map's own ids. See #ui-render
// and #ui-reflink.
import { renderInline, renderMarkdown } from "../../client/markdown";
import type { MapState } from "../map/fold";
import { viewPath } from "./address";

/** Block Markdown with live references to every id the map can open now. */
export function renderText(map: MapState, text: string): string {
  return renderMarkdown(text, { known: new Set(map.nodes.keys()), href: viewPath });
}

/** A title or a one-line text: inline Markdown, so a backtick span reads as code, with no link. */
export function renderLine(text: string): string {
  return renderInline(text);
}
