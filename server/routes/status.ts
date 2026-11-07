// The status route: the server answers and names its project.
import type { Route } from "./route";

export const status: Route = {
  path: "/api/status",
  handle: (_req, ctx) => Response.json({ status: "ok", project: ctx.project, pid: ctx.pid }),
};
