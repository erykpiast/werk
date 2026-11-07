// Builds the request handler of the server from the route entries.
import type { Route, RouteContext } from "../routes/route";
import { routes as defaultRoutes } from "../routes/router";
import { refuse } from "./trust";

/** The trust check runs first, before routing, so every route is covered without its own check. */
export function makeHandler(
  ctx: RouteContext,
  routes: Route[] = defaultRoutes,
): (req: Request) => Response | Promise<Response> {
  return (req) => {
    const { pathname } = new URL(req.url);
    const route = routes.find((r) => r.path === pathname);
    const refusal = refuse(req, ctx.live.token, route?.write === true);
    if (refusal) return refusal;
    return route ? route.handle(req, ctx) : new Response("not found", { status: 404 });
  };
}
