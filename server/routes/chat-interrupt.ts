// The interrupt route: stops the running turn. See #chat-turns.
import type { Route } from "./route";

export const chatInterrupt: Route = {
  path: "/api/chat/interrupt",
  write: true,
  handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    return Response.json({ interrupted: ctx.live.chat.interrupt() });
  },
};
