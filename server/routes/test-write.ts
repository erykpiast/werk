// A write route that changes nothing. It lets a test prove that the trust check guards writes.
import type { Route } from "./route";

export const testWrite: Route = {
  path: "/api/test-write",
  write: true,
  handle: () => new Response("done"),
};
