// The settings route: a new model, advisor or effort for the conversation. See #chat-model and
// #chat-effort.
import type { Route } from "./route";

export const chatSettings: Route = {
  path: "/api/chat/settings",
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let body: { model?: unknown; advisor?: unknown; effort?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json({ error: "the body is not JSON" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null) {
      return Response.json({ error: "the body is not an object" }, { status: 400 });
    }
    const result = ctx.live.chat.configure({
      model: body.model,
      advisor: body.advisor,
      effort: body.effort,
    });
    return result.ok
      ? Response.json({ ok: true })
      : Response.json({ error: result.error }, { status: 400 });
  },
};
