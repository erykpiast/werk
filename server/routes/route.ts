// The shape of one route. Each route lives in its own module and is listed in the router.
import type { Live } from "../serve/live";

export type RouteContext = { project: string; pid: number; live: Live };

export type Route = {
  path: string;
  /** A route that changes state or starts an agent; it needs the server's token. */
  write?: boolean;
  handle: (req: Request, ctx: RouteContext) => Response | Promise<Response>;
};
