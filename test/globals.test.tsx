// See #how-test-globals: one DOM per process, and the runtime's own network function put back.
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";

const servers: { stop: (force?: boolean) => unknown }[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) void server.stop(true);
});

test("a component test renders into the registered DOM and removes what it rendered", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<button type="button">press</button>));
    expect(host.querySelector("button")?.textContent).toBe("press");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
  expect(document.body.querySelector("button")).toBeNull();
});

test("a server test in the same process reaches a local server with the runtime's network function", async () => {
  expect(typeof document).toBe("object");
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("served") });
  servers.push(server);
  const res = await fetch(`http://127.0.0.1:${server.port}/`);
  expect(await res.text()).toBe("served");
});

test("the runtime's timers and streams are the real ones, not the DOM's", () => {
  expect(String(setTimeout)).toContain("native code");
  expect(String(ReadableStream)).toContain("ReadableStream");
  expect(fetch.toString()).not.toContain("happy-dom");
});
