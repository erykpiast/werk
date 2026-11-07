// Builds the request handler of the server from the route entries.
import type { RouteContext } from "../routes/route";
import { routes } from "../routes/router";

export function makeHandler(ctx: RouteContext): (req: Request) => Response | Promise<Response> {
  return (req) => {
    const { pathname } = new URL(req.url);
    const route = routes.find((r) => r.path === pathname);
    return route ? route.handle(req, ctx) : new Response("not found", { status: 404 });
  };
}
