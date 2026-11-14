import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { WriteResult } from "../card-actions";
import { BuildControl } from "./build-button";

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

const button = () => host.querySelector('[data-action="build"]') as HTMLButtonElement;
const draw = (
  gate: Parameters<typeof BuildControl>[0]["gate"],
  send: (p: string) => Promise<WriteResult>,
) => act(async () => root.render(<BuildControl subtree="sub" gate={gate} send={send} />));

test("an enabled Build sends its write once and then waits", async () => {
  const sent: string[] = [];
  await draw({ enabled: true, blockers: [] }, async (path) => {
    sent.push(path);
    return { ok: true };
  });
  expect(button().disabled).toBe(false);
  await act(async () => {
    button().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(sent).toEqual(["/api/subtree-build/sub"]);
  expect(button().disabled).toBe(true);
});

test("a gate with a blocker draws a disabled Build and links the blocking card", async () => {
  await draw({ enabled: false, blockers: [{ id: "mail", title: "Mail" }] }, async () => ({
    ok: true,
  }));
  expect(button().disabled).toBe(true);
  expect(host.querySelector('[data-blocker="mail"]')?.getAttribute("href")).toBe("/map/mail");
  expect(host.querySelector('[data-blocker="mail"]')?.textContent).toBe("Mail");
});

test("a refusal shows beside the button", async () => {
  await draw({ enabled: true, blockers: [] }, async () => ({
    ok: false,
    error: "a run is in progress on this subtree: run r1",
  }));
  await act(async () => {
    button().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(host.querySelector('[data-part="error"]')?.textContent).toContain("run r1");
  expect(button().disabled).toBe(false);
});

test("under a running ancestor Build stays visible, disabled, and names the blocking run", async () => {
  await act(async () =>
    root.render(
      <BuildControl
        subtree="sub"
        gate={{ enabled: true, blockers: [] }}
        send={async () => ({ ok: true })}
        blocked={{ run: "r9", subtree: "parent", same: false }}
      />,
    ),
  );
  expect(button().disabled).toBe(true);
  const by = host.querySelector('[data-part="blocked-by"]') as HTMLElement;
  expect(by.textContent).toContain("Blocked by the run on parent");
  expect(by.querySelector("a")?.getAttribute("href")).toBe("/board#plan-parent");
});
