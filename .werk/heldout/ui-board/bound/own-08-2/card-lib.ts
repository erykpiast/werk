// Helpers of the held-out tests of ui-board/08: a board with ticket cards, built from board log events.
import type { Subprocess } from "bun";
import { type Project, project, startServer } from "./lib";

export { assert, browser, check, until } from "./lib";

const stamp = { commit: "abc" };

/** A live process whose id a session or a run can name. */
export function livePid() {
  const proc: Subprocess = Bun.spawn(["sleep", "300"], { stdout: "ignore", stderr: "ignore" });
  return { pid: proc.pid, stop: () => proc.kill("SIGKILL") };
}

export const plan = (id: string, title: string, o: { blockedBy?: string[]; plan?: string } = {}) => ({
  type: "ticket_planned",
  id,
  title,
  blocked_by: o.blockedBy ?? [],
  cards: {},
  ...(o.plan ? { plan: o.plan } : {}),
});
export const move = (id: string, to: string, reason?: string) => ({
  type: "ticket_moved",
  id,
  to,
  ...(reason ? { reason } : {}),
});
export const planStart = (planId: string, subtree: string, pid: number) => ({
  type: "plan_started",
  plan: planId,
  subtree,
  pid,
  stamp,
});
export const planEnd = (planId: string) => ({ type: "plan_ended", plan: planId, how: "ok", reason: "placed" });
export const runStart = (run: string, subtree: string, pid: number, planId?: string) => ({
  type: "run_started",
  run,
  subtree,
  pid,
  stamp,
  ...(planId ? { plan: planId } : {}),
});
export const buildStart = (build: string, id: string, pid: number) => ({
  type: "build_started",
  build,
  id,
  pid,
  cap: 5,
  stamp,
});
export const redPass = (build: string, pass: number) => ({
  type: "pass_recorded",
  build,
  pass,
  result: "red",
  class: "code",
  gate: { kind: "check", name: "test" },
});
export const sessionStart = (session: string, ticket: string, pid: number) => ({
  type: "session_started",
  session,
  pid,
  log: `${session}.log`,
  ticket,
});

export async function withBoard(body: (p: Project, url: string) => Promise<void>) {
  const p = project();
  const server = await startServer(p);
  try {
    await body(p, server.url);
  } finally {
    await server.stop();
    p.done();
  }
}

/** A ticket moved to done through building and merging, with the given steps of a held-out run. */
export function doneWithHeldOut(p: Project, id: string, pid: number, steps: string[]) {
  const [subtree] = id.split("/");
  void subtree;
  p.append(
    move(id, "building"),
    move(id, "merging"),
    { type: "ticket_merged", id, commit: "c1", base: "b1", red: [] },
    move(id, "done"),
  );
  const build = `b-${id.replace("/", "-")}`;
  p.append(buildStart(build, id, pid), redPass(build, 1), redPass(build, 2));
  p.append({
    type: "held_out_result",
    id,
    build,
    pass: 1,
    steps: steps.map((result, i) => ({ step: `s${i}`, result })),
  });
}

/** The card's first-row parts and their boxes, read in the page. */
export const cardBoxes = (page: import("@playwright/test").Page, id: string) =>
  page.evaluate((ticket) => {
    const card = document.querySelector(`[data-ticket="${ticket}"]`) as HTMLElement;
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
    };
    const parts = [...card.querySelectorAll("[data-part]")].map((el) => ({
      part: el.getAttribute("data-part") as string,
      ...box(el),
      over: (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1,
    }));
    return { card: box(card), parts, title: card.getAttribute("title") };
  }, id);
