// The live channel route: one event stream per page.
import type { Route } from "./route";

export const live: Route = {
  path: "/api/live",
  handle: (_req, ctx) => ctx.live.channel.connect(),
};
