import { expect, test } from "bun:test";

// The two tests share one process; the component test runs first.
test("02.5 component test renders a button, checks it and removes it", () => {
  const button = document.createElement("button");
  button.textContent = "Press";
  document.body.append(button);
  expect(document.body.querySelector("button")?.textContent).toBe("Press");
  button.remove();
  expect(document.body.querySelector("button")).toBeNull();
});

test("02.5 server test reaches a local test server with the real fetch", async () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response("pong") });
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(await res.text()).toBe("pong");
  } finally {
    server.stop(true);
  }
});

test("02.5 the cleaned environment holds no werk, agent or git setting", () => {
  for (const name of Object.keys(process.env))
    expect(/^(WERK|CLAUDE|ANTHROPIC|GIT_)/.test(name)).toBe(false);
});
