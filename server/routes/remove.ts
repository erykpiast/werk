// The remove route: the ✕ of the page. See #ui-remove-btn and #ui-page-writes.
// The person's removal takes effect at once, as the person's removal from the command line does.
import { WriteRefused } from "../map/store";
import type { Route } from "./route";

const PREFIX = "/api/remove/";

export const removeWrite: Route = {
  path: PREFIX,
  matches: (pathname) => pathname.startsWith(PREFIX),
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let id: string;
    try {
      id = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    let reparent = false;
    try {
      const body = (await req.json()) as { reparent?: unknown };
      reparent = body?.reparent === true;
    } catch {
      // A body with no JSON is a removal with the subtree.
    }
    if (!ctx.store.read().map.nodes.has(id)) {
      return Response.json({ error: `unknown node ${id}` }, { status: 404 });
    }
    try {
      ctx.store.write([{ type: "removed", id, ...(reparent ? { reparent: true } : {}) }]);
    } catch (error) {
      if (error instanceof WriteRefused)
        return Response.json({ error: error.message }, { status: 409 });
      throw error;
    }
    const taken = [...(ctx.store.read().map.removals.get(id)?.taken ?? [])].map((t) => t.node.id);
    return Response.json({ ok: true, removed: taken });
  },
};
