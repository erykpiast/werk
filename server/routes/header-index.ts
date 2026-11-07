// The header index read. It changes nothing, so it carries no token. See #ui-header-index.
import { headerIndex } from "../view/header-index";
import type { Route } from "./route";

export const headerIndexRead: Route = {
  path: "/api/index",
  handle: (_req, ctx) =>
    Response.json(headerIndex(ctx.read().map), { headers: { "cache-control": "no-store" } }),
};
