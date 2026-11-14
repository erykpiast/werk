import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, folder, scratch, until, withAppCopy, withHome, withServer } from "./b-lib.ts";
import { editSource, listener, sendChat } from "./v-lib.ts";

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, []);
        await withServer(dir, home.env, async (s) => {
          await addProject(s.url, home, dir, "p");
          const ping = async () => (await (await fetch(`${s.url}/p/p/api/ping`)).json()) as { answer?: string };
          expect((await ping()).answer).toBeUndefined();
          const process = listener(s.url);
          expect(process).not.toBe("");
          // The chat agent is in the middle of a turn.
          const turn = await sendChat(s.url, "hello");
          expect(turn.status, "the chat message starts no turn").toBeLessThan(300);
          // An agent edits a route handler so that it gives a new answer.
          editSource(app, "server/serve/routes.ts", "Response.json({ project: name, root: context.root })", 'Response.json({ project: name, root: context.root, answer: "new" })');
          const after = await until(ping, (b) => b.answer === "new");
          expect(after.answer).toBe("new");
          expect(listener(s.url)).toBe(process);
          // The turn continues and ends normally.
          const log = await until(async () => (await (await fetch(`${s.url}/p/p/api/chat`)).json()) as { state?: string }, (c) => c.state === "ended" || c.state === "idle");
          expect(log).toBeTruthy();
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));
