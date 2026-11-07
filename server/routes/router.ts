// The route entries of the server. A new route is a module of its own and one line here.
import type { Route } from "./route";
import { status } from "./status";

export const routes: Route[] = [status];
