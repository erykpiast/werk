import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SubtreeState } from "../../server/board/subtree-run";
import { planDrawerOfHash, planDrawerPath } from "../place";
import { SubtreeRunIsland } from "./subtree-run-island";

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

const state = (plan: SubtreeState["plan"]): SubtreeState => ({
  subtree: "sub",
  plan,
  tickets: 0,
  unfinished: 0,
  run: { state: "none" },
  restart: { builds: [], tickets: [], done: 0 },
});

const draw = (read: SubtreeState, tick = 0) =>
  act(async () =>
    root.render(
      <SubtreeRunIsland
        subtree="sub"
        load={async () => read}
        send={async () => ({ ok: true })}
        tick={tick}
      />,
    ),
  );

test("a creating plan shows a marker with its step that links to the plan drawer", async () => {
  await draw(
    state({ subtree: "sub", state: "creating", plan: "p1", step: "spec writer", tickets: 0 }),
  );
  const marker = host.querySelector('[data-part="planning-marker"]') as HTMLAnchorElement;
  expect(marker.textContent).toContain("spec writer");
  expect(marker.getAttribute("href")).toBe(planDrawerPath("sub"));
});

test("a plan in any other state shows no marker", async () => {
  await draw(state({ subtree: "sub", state: "building", plan: "p1", tickets: 2 }));
  expect(host.querySelector('[data-part="planning-marker"]')).toBeNull();
});

test("the drawer hash names the subtree and round-trips", () => {
  expect(planDrawerOfHash(new URL(`http://x${planDrawerPath("a/b")}`).hash)).toBe("a/b");
  expect(planDrawerOfHash("#plan-a")).toBeUndefined();
  expect(planDrawerOfHash("#open-plan-")).toBeUndefined();
});
