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
    const route = routes.find((r) => (r.matches ? r.matches(pathname) : r.path === pathname));
    const refusal = refuse(req, ctx.live.token, route?.write === true);
    if (refusal) return refusal;
    if (route) return route.handle(req, ctx);
    return clientFile(req, ctx);
  };
}

/** A client file, such as a script or a style sheet. Only a GET reaches the client. */
async function clientFile(req: Request, ctx: RouteContext): Promise<Response> {
  if (req.method === "GET" || req.method === "HEAD") {
    const file = await ctx.live.client.asset(req);
    if (file) return file;
  }
  return new Response("not found", { status: 404 });
}
