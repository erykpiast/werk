// The answer route: a decision on one open question of the agent. A closed question is refused with
// a conflict, so a question is answered once. See #chat-approval and #chat-question-form.
import type { Route } from "./route";

export const chatAnswer: Route = {
  path: "/api/chat/answer",
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let body: { id?: unknown; decision?: unknown; picks?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json({ error: "the body is not JSON" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null) {
      return Response.json({ error: "the body is not an object" }, { status: 400 });
    }
    const result = ctx.live.chat.answer({
      id: body.id,
      decision: body.decision,
      picks: body.picks,
    });
    if (result.ok) return Response.json({ ok: true });
    return Response.json(
      { error: result.error },
      { status: result.error === "the question is closed" ? 409 : 400 },
    );
  },
};
