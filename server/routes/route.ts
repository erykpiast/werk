// The shape of one route. Each route lives in its own module and is listed in the router.
export type RouteContext = { project: string; pid: number };

export type Route = {
  path: string;
  handle: (req: Request, ctx: RouteContext) => Response | Promise<Response>;
};
