// The view read routes: one card's HTML with its neighbours, and the home's HTML.
// See #how-stack-api and #how-stack-islands. Each answer is a fragment for the view slot.
import { renderCard, renderHome, renderNotFound } from "../view/card-html";
import type { Route } from "./route";

const CARD_PREFIX = "/api/card/";
const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };

export const cardRead: Route = {
  path: CARD_PREFIX,
  matches: (pathname) => pathname.startsWith(CARD_PREFIX),
  handle(_req, ctx) {
    const encoded = new URL(_req.url).pathname.slice(CARD_PREFIX.length);
    let id: string;
    try {
      id = decodeURIComponent(encoded);
    } catch {
      return new Response(renderNotFound(encoded), { status: 404, headers: HEADERS });
    }
    const html = renderCard(ctx.read().map, id);
    return html === undefined
      ? new Response(renderNotFound(id), { status: 404, headers: HEADERS })
      : new Response(html, { headers: HEADERS });
  },
};

export const homeRead: Route = {
  path: "/api/home",
  handle: (_req, ctx) => new Response(renderHome(ctx.read().map), { headers: HEADERS }),
};
