// The shape of one route. Each route lives in its own module and is listed in the router.
import type { Folded } from "../map/fold";
import type { Live } from "../serve/live";

export type RouteContext = {
  project: string;
  pid: number;
  live: Live;
  /** Folds the whole log. A view reads the map through it on each request. */
  read: () => Folded;
};

export type Route = {
  path: string;
  /** Answers more than the one path, when the route owns a family of addresses. */
  matches?: (pathname: string) => boolean;
  /** A route that changes state or starts an agent; it needs the server's token. */
  write?: boolean;
  handle: (req: Request, ctx: RouteContext) => Response | Promise<Response>;
};
