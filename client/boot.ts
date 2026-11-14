// Starts the client: the project name and the first place, found before the first draw.
// See #ui-tabs: a reload finds the stored place first and never draws the home and then jumps.

import type { PlanDetail } from "../server/board/plan-detail";
import type { StepDetail } from "../server/board/step-detail";
import type { SubtreeState } from "../server/board/subtree-run";
import type { TicketDetail } from "../server/board/ticket-detail";
import type { BoardView } from "../server/board/view";
import { TicketMissing } from "./board/ticket-missing";
import type { WriteResult } from "./card-actions";
import type { HeaderIndex } from "./header-index";
import { BOARD_READ_PATH, type Place, pathOf, readPathOf, startPlace, storageKey } from "./place";
import type { Read } from "./view-reader";

export function projectName(doc: Pick<Document, "querySelector">): string {
  return doc.querySelector('meta[name="werk-project"]')?.getAttribute("content") ?? "";
}

/** The first place. A stored place at the bare address replaces the address in place. */
export function bootPlace(
  win: Pick<Window, "location" | "history">,
  storage: Pick<Storage, "getItem">,
  project: string,
): { place: Place; restored: boolean } {
  const start = startPlace(win.location.pathname, storage.getItem(storageKey(project)));
  if (win.location.pathname !== pathOf(start.place)) {
    win.history.replaceState(null, "", pathOf(start.place));
  }
  return start;
}

/** Reads the HTML of a place. A card the map does not hold answers 404 with the not-found page. */
export async function loadPlace(place: Place, get: typeof fetch = fetch): Promise<Read> {
  const res = await get(readPathOf(place), { headers: { accept: "text/html" } });
  if (res.status !== 200 && res.status !== 404) throw new Error(`the read failed: ${res.status}`);
  return { status: res.status === 200 ? "ok" : "missing", html: await res.text() };
}

/** Reads the board as JSON. It changes nothing, so it carries no token. See #ui-board-columns. */
export async function loadBoard(get: typeof fetch = fetch): Promise<BoardView> {
  const res = await get(BOARD_READ_PATH, { headers: { accept: "application/json" } });
  if (res.status !== 200) throw new Error(`the board read failed: ${res.status}`);
  return (await res.json()) as BoardView;
}

/** Reads the header index. It changes nothing, so it carries no token. See #ui-header-index. */
export async function loadIndex(get: typeof fetch = fetch): Promise<HeaderIndex> {
  const res = await get("/api/index", { headers: { accept: "application/json" } });
  if (res.status !== 200) throw new Error(`the index read failed: ${res.status}`);
  return (await res.json()) as HeaderIndex;
}

/** The server's token, from the meta tag of the page. See #proj-serve-trust. */
export function tokenOf(doc: Pick<Document, "querySelector">): string {
  return doc.querySelector('meta[name="werk-token"]')?.getAttribute("content") ?? "";
}

export const TOKEN_HEADER = "x-werk-token";

/** Sends a write of the page with the token and reads the server's answer. See #ui-page-writes. */
export async function sendWrite(
  token: string,
  path: string,
  body?: unknown,
  post: typeof fetch = fetch,
): Promise<WriteResult> {
  const res = await post(path, {
    method: "POST",
    headers: {
      [TOKEN_HEADER]: token,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.ok) return { ok: true };
  let error = `the write failed: ${res.status}`;
  try {
    const answer = (await res.json()) as { error?: unknown };
    if (typeof answer.error === "string") error = answer.error;
  } catch {
    // The answer holds no JSON, so the status stays the message.
  }
  return { ok: false, error };
}

/** The address of one ticket's read. The id holds a slash, so it is URL-encoded. */
export const ticketReadPath = (id: string) => `/api/ticket/${encodeURIComponent(id)}`;

/** The address of the read of one step of a ticket's pass. */
export const ticketStepPath = (id: string, run: string, stepId: string) =>
  `/api/ticket-step/${encodeURIComponent(id)}?run=${encodeURIComponent(run)}&step=${encodeURIComponent(stepId)}`;

/** The address of one ticket's archive write. */
export const ticketTriggerPath = (id: string) => `/api/ticket-trigger/${encodeURIComponent(id)}`;
export const ticketArchivePath = (id: string) => `/api/ticket-archive/${encodeURIComponent(id)}`;

/** Reads one ticket for its drawer. It changes nothing, so it carries no token. See #ui-board-drawer. */
export async function loadTicket(id: string, get: typeof fetch = fetch): Promise<TicketDetail> {
  const res = await get(ticketReadPath(id), { headers: { accept: "application/json" } });
  if (res.status === 404) throw new TicketMissing(`no ticket ${id} is on the board`);
  if (res.status !== 200) throw new Error(`the ticket read failed: ${res.status}`);
  return (await res.json()) as TicketDetail;
}

/** Reads one step of a pass for the click on its box. It changes nothing, so it carries no token. */
export async function loadTicketStep(
  id: string,
  run: string,
  stepId: string,
  get: typeof fetch = fetch,
): Promise<StepDetail> {
  const res = await get(ticketStepPath(id, run, stepId), {
    headers: { accept: "application/json" },
  });
  if (res.status !== 200) throw new Error(`the step read failed: ${res.status}`);
  return (await res.json()) as StepDetail;
}

/** The address of one plan's read. The subtree may hold a slash, so it is URL-encoded. */
export const planReadPath = (subtree: string) => `/api/plan/${encodeURIComponent(subtree)}`;

/** Reads one plan for its drawer. It changes nothing, so it carries no token. See #ui-board-plan. */
export async function loadPlan(subtree: string, get: typeof fetch = fetch): Promise<PlanDetail> {
  const res = await get(planReadPath(subtree), { headers: { accept: "application/json" } });
  if (res.status !== 200) throw new Error(`the plan read failed: ${res.status}`);
  return (await res.json()) as PlanDetail;
}

/** Reads the run state of one subtree for its card hero. It changes nothing, so it carries no token. */
export async function loadSubtree(id: string, get: typeof fetch = fetch): Promise<SubtreeState> {
  const res = await get(`/api/subtree/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" },
  });
  if (res.status !== 200) throw new Error(`the subtree read failed: ${res.status}`);
  return (await res.json()) as SubtreeState;
}
