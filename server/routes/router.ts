// The route entries of the server. A new route is a module of its own and one line here.
import { live } from "./live";
import { page } from "./page";
import type { Route } from "./route";
import { status } from "./status";
import { testWrite } from "./test-write";

export const routes: Route[] = [status, live, page, testWrite];
