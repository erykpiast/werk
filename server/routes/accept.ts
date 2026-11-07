// The accept route: the ✓ of the page. See #ui-accept-btn and #ui-page-writes.
// It checks that something still waits on the node, then makes the same accept as the command line.
import { runAccept } from "../agent/accept-run";
import { WriteRefused } from "../map/store";
import type { Route } from "./route";

const PREFIX = "/api/accept/";

export const acceptWrite: Route = {
  path: PREFIX,
  matches: (pathname) => pathname.startsWith(PREFIX),
  write: true,
  handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let id: string;
    try {
      id = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const node = ctx.store.read().map.nodes.get(id);
    if (!node) return Response.json({ error: `unknown node ${id}` }, { status: 404 });
    if (!node.ghost && node.pending === undefined) {
      return Response.json(
        { error: `nothing waits on #${id}: it may be accepted already` },
        { status: 409 },
      );
    }
    try {
      const result = runAccept(ctx.store, id);
      return typeof result === "string"
        ? Response.json({ error: result }, { status: 409 })
        : Response.json({ ok: true, accepted: result.ids });
    } catch (error) {
      if (error instanceof WriteRefused)
        return Response.json({ error: error.message }, { status: 409 });
      throw error;
    }
  },
};
