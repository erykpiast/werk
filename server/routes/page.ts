// The served page for every map-view address. It carries the server's token in a meta tag.
// See #proj-serve-trust, #ui-routes and #how-stack-view-with-route.
import { isViewAddress } from "../view/address";
import { injectMeta } from "../view/shell";
import type { Route } from "./route";

/** The page of a server that has no client to hand out: it says what to do. */
const NO_CLIENT = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>werk</title></head>
  <body><p>The client is not built. Run make build, or start werk with make dev.</p></body>
</html>
`;

export const page: Route = {
  path: "/",
  matches: isViewAddress,
  async handle(_req, ctx) {
    const html = await ctx.live.client.page();
    return new Response(
      injectMeta(html ?? NO_CLIENT, { token: ctx.live.token, project: ctx.project }),
      {
        status: html === undefined ? 503 : 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      },
    );
  },
};
