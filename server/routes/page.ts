// The served page. It carries the server's token in a meta tag. See #proj-serve-trust.
import type { Route } from "./route";

export const page: Route = {
  path: "/",
  handle: (_req, ctx) =>
    new Response(
      `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="werk-token" content="${ctx.live.token}" />
    <title>werk</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
    ),
};
