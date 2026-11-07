// The server-rendered HTML of the map views. See #ui-card-page, #ui-home and #how-stack-islands.
// A view is a fragment for the view slot: no script, so it never hydrates. Every part is drawn by
// a shared presentational component; this file picks what each one shows.
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Home, type HomeColumnProps } from "../../client/cards/home";
import { NotFound } from "../../client/cards/not-found";
import { CardPage, UpLink } from "../../client/cards/page";
import type { MapState } from "../map/fold";
import { rollup } from "../map/rollup";
import { viewPath } from "./address";
import { countsElement } from "./counts";
import { heroElement } from "./hero";
import { killElement } from "./kill";
import { linksElement } from "./links";
import { boxOf, iconOf, lookOf } from "./look";
import { notesElement } from "./notes";
import { renderLine, renderText } from "./text";
import { optionsElement, subCardsElement, tileProps } from "./tiles";

/** The page of one card, or undefined when the map holds no node with that id. */
export function renderCard(map: MapState, id: string): string | undefined {
  const node = map.nodes.get(id);
  if (!node) return undefined;
  const parent = node.parent === undefined ? undefined : map.nodes.get(node.parent);
  const up =
    node.parent === undefined
      ? undefined
      : createElement(UpLink, {
          href: viewPath(node.parent),
          titleHtml: renderLine(parent?.title ?? node.parent),
        });
  const children = createElement(
    Fragment,
    null,
    heroElement(map, node),
    killElement(map, node),
    subCardsElement(map, node.id),
    optionsElement(map, node.id),
    linksElement(map, node),
    notesElement(map, node.id),
  );
  return renderToStaticMarkup(createElement(CardPage, { id: node.id, up, children }));
}

/** The page that says the map holds no card with the id. */
export function renderNotFound(id: string): string {
  return renderToStaticMarkup(createElement(NotFound, { id, home: viewPath() }));
}

function column(map: MapState, id: string): HomeColumnProps {
  const node = map.nodes.get(id);
  if (!node) return { root: id, tiles: [] };
  const look = lookOf(map, node);
  const children = [...map.nodes.values()].filter(
    (n) => n.kind === "card" && !n.ghost && n.parent === id,
  );
  return {
    root: id,
    card: {
      box: boxOf(node, look),
      icon: iconOf(node),
      href: viewPath(node.id),
      titleHtml: renderLine(node.title),
      titleText: node.title,
      whyHtml: renderText(map, node.why),
      cards: rollup(map, id).cards,
      counts: countsElement(map, id),
    },
    tiles: children.map((child) => tileProps(map, child)),
  };
}

/** The home: the requirements and the build rules in two columns. */
export function renderHome(map: MapState): string {
  return renderToStaticMarkup(
    createElement(Home, { columns: [column(map, "what"), column(map, "how")] }),
  );
}
