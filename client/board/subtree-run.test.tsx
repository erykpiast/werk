import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SubtreeState } from "../../server/board/subtree-run";
import type { WriteResult } from "../card-actions";
import { SubtreeRunControls } from "./subtree-run";

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const state = (more: Partial<SubtreeState> = {}): SubtreeState => ({
  subtree: "sub",
  plan: { subtree: "sub", state: "stopped", reason: "stopped by SIGINT", tickets: 2 },
  tickets: 2,
  unfinished: 2,
  run: { state: "stopped", id: "r1", reason: "stopped by SIGINT" },
  restart: {
    builds: [{ id: "b1", ticket: "sub/2" }],
    tickets: [
      { id: "sub/1", title: "One", column: "ready" },
      { id: "sub/2", title: "Two", column: "building" },
    ],
    done: 3,
  },
  ...more,
});

const draw = async (s: SubtreeState, send: (p: string) => Promise<WriteResult>) =>
  act(async () => root.render(<SubtreeRunControls state={s} send={send} where="hero" />));
const button = (action: string) =>
  host.querySelector(`[data-action="${action}"]`) as HTMLButtonElement;
const click = (el: Element) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

test("a stopped run shows its reason, with Resume and Restart… enabled and a link to the board", async () => {
  await draw(state(), async () => ({ ok: true }));
  expect(host.textContent).toContain("stopped by SIGINT");
  expect(button("resume").disabled).toBe(false);
  expect(button("restart").textContent).toBe("Restart…");
  expect(host.querySelector('[data-part="board-link"]')?.getAttribute("href")).toBe("/board");
});

test("Resume sends its write, then both controls stay disabled until the run state changes", async () => {
  const sent: string[] = [];
  const send = async (path: string) => {
    sent.push(path);
    return { ok: true } as const;
  };
  await draw(state(), send);
  await click(button("resume"));
  expect(sent).toEqual(["/api/subtree-resume/sub"]);
  expect(button("resume").disabled).toBe(true);
  expect(button("restart").disabled).toBe(true);
  await draw(state({ run: { state: "running", id: "r2" } }), send);
  expect(button("resume").disabled).toBe(true);
});

test("Restart… lists what it ends and sends nothing until it is confirmed", async () => {
  const sent: string[] = [];
  const send = async (path: string) => {
    sent.push(path);
    return { ok: true } as const;
  };
  await draw(state(), send);
  await click(button("restart"));
  const list = host.querySelector('[data-part="restart-list"]') as HTMLElement;
  expect(list.querySelectorAll('[data-end="build"]')).toHaveLength(1);
  expect(list.querySelectorAll('[data-end="ticket"]')).toHaveLength(2);
  expect(list.textContent).toContain("3 done tickets stay");
  expect(sent).toEqual([]);
  await click(host.querySelector('[data-answer="confirm"]') as Element);
  expect(sent).toEqual(["/api/subtree-restart/sub"]);
});

test("under a running ancestor both controls are visible and disabled, and the blocker is linked", async () => {
  await draw(state({ blocked: { run: "r9", subtree: "parent", same: false } }), async () => ({
    ok: true,
  }));
  expect(button("resume").disabled).toBe(true);
  expect(button("restart").disabled).toBe(true);
  const by = host.querySelector('[data-part="blocked-by"]') as HTMLElement;
  expect(by.textContent).toContain("Blocked by the run on parent");
  expect(by.querySelector("a")?.getAttribute("href")).toBe("/board#plan-parent");
});

test("Resume is the larger control and Restart… the smaller one", async () => {
  await draw(state(), async () => ({ ok: true }));
  expect(button("resume").className).toContain("font-semibold");
  expect(button("restart").className).not.toContain("font-semibold");
});

test("a refused write shows the server's reason", async () => {
  await draw(state(), async () => ({ ok: false, error: "a run is in progress" }));
  await click(button("resume"));
  expect(host.querySelector('[data-part="error"]')?.textContent).toBe("a run is in progress");
  expect(button("resume").disabled).toBe(false);
});

test("a finished run offers a digest link that opens it", async () => {
  const opened: string[] = [];
  await act(async () =>
    root.render(
      <SubtreeRunControls
        state={state({
          run: { state: "ended", id: "r1" },
          digest: { run: "r1", gate: "G2", sections: [] },
        })}
        send={async () => ({ ok: true })}
        where="board"
        onOpenDigest={(run) => opened.push(run)}
      />,
    ),
  );
  await click(host.querySelector('[data-part="digest-link"]') as Element);
  expect(opened).toEqual(["r1"]);
});
