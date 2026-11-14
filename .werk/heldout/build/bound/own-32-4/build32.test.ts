// Held-out steps of build/32: a decision of a build becomes one proposed, decided card when the run
// (or a single build outside a run) ends. Real `werk run` and `werk build` with the scripted agent.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { heldLinks } from "../server/map/held";
import { openStore } from "../server/map/store";
import { type Ctx, cleanup, werk } from "./lib-bind";
import { agents, plan, runToEnd, ticketText } from "./lib27";

setDefaultTimeout(240000);
afterAll(cleanup);

const PAGE = "The page can change the map";
const ACCEPTS = "Accepts are one card at a time";
const RULE = "The page writes only an accept and a removal";
const REVIEW = "A third kind of write is needed";
const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const reply = (...steps: object[]) => [...steps, { event: result }];

const must = (c: Ctx, ...argv: string[]) => {
  const r = werk(c, ...argv);
  if (r.code !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.out}${r.err}`);
  return r;
};
function card(c: Ctx, id: string, title: string) {
  must(c, "add", id, "--title", title, "--why", "w", "--parent", "what", "--who", "me");
  must(c, "accept", id, "--actor", "you");
  must(c, "kill", id, "--form", "revisit");
  must(c, "status", id, "decided");
}

const decide = (extra = "", cards = "--card page-write") =>
  `werk decide app/1 --question "How narrow is the page write?" --option "two narrow routes — small" --option "one general write route — wide" --chosen "two narrow routes" --rule "${RULE}" --why "the page needs little" --review "${REVIEW}" ${cards} ${extra}`;
const touch = { run: { command: 'touch "$(basename "$PWD").txt"' } };

async function project(prefix: string, command: string) {
  const c = await plan(prefix, [{ n: 1, text: ticketText() }]);
  card(c, "page-write", PAGE);
  card(c, "accepts-one", ACCEPTS);
  agents(c, reply({ run: { command } }, touch));
  return c;
}
const nodes = async (c: Ctx) => (await openStore(c.map)).read().map;
const proposedCard = async (c: Ctx, id = "app-1-d1") => {
  const map = await nodes(c);
  return { map, node: map.nodes.get(id), held: heldLinks(map) };
};

describe("32", () => {
  test("32.1 a run ends with one decided proposed card", async () => {
    const c = await project("b32-1", decide());
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code).toBe(0);
    const { map, node } = await proposedCard(c);
    expect(node?.ghost).toBe(true);
    expect(node?.title).toBe(RULE);
    expect(node?.parent).toBe("page-write");
    expect(node?.status).toBe("decided");
    expect(node?.who).toBe("you");
    expect(node?.kill?.map((k) => k.words.text)).toEqual([REVIEW]);
    const options = [...map.nodes.values()].filter((n) => n.kind === "option");
    expect(options.map((o) => o.title)).toEqual(["one general write route"]);
    const cards = [...map.nodes.values()].filter((n) => n.ghost && n.kind === "card");
    expect(cards.map((n) => n.id)).toEqual(["app-1-d1"]);
  });

  test("32.2 links keep the reasons and stay held until the accept", async () => {
    const c = await project(
      "b32-2",
      decide(`--basis "accepts-one — the accept route takes one id"`, "--card page-write --card accepts-one"),
    );
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code).toBe(0);
    const before = await proposedCard(c);
    const dep = (m: typeof before.map) =>
      m.links.find((l) => l.from === "app-1-d1" && l.to === "accepts-one" && l.type === "depends_on");
    expect(dep(before.map)?.why).toBe("the accept route takes one id");
    expect(before.held).toContainEqual(dep(before.map) as never);
    expect(before.node?.status).toBe("decided");
    must(c, "accept", "app-1-d1", "--actor", "you");
    const after = await proposedCard(c);
    expect(after.node?.ghost).toBe(false);
    expect(after.node?.status).toBe("decided");
    expect(dep(after.map)?.why).toBe("the accept route takes one id");
    expect(after.held.some((l) => l.from === "app-1-d1")).toBe(false);
  });

  test("32.3 an id already in the map stops the conversion with an error", async () => {
    const c = await project("b32-3", decide());
    must(c, "add", "app-1-d1", "--title", "Old title", "--why", "old why", "--body", "old body", "--parent", "what", "--who", "me");
    must(c, "accept", "app-1-d1", "--actor", "you");
    const before = (await proposedCard(c)).node;
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.out + r.err).toContain("app-1-d1");
    const { map, node } = await proposedCard(c);
    expect(node?.title).toBe("Old title");
    expect(node?.why).toBe(before?.why as string);
    expect(node?.body).toBe(before?.body as string);
    expect([...map.nodes.keys()].filter((id) => id.startsWith("app-1-d1"))).toEqual(["app-1-d1"]);
  });

  test("32.4 a single build outside a run proposes its decision card", async () => {
    const c = await project("b32-4", decide());
    const r = werk(c, "build", "app/1", "--cap", "5");
    expect(r.code).toBe(0);
    const { map, node } = await proposedCard(c);
    expect(node?.ghost).toBe(true);
    expect(node?.parent).toBe("page-write");
    expect(node?.status).toBe("decided");
    expect(node?.who).toBe("you");
    expect(node?.kill?.map((k) => k.words.text)).toEqual([REVIEW]);
    const options = [...map.nodes.values()].filter((n) => n.kind === "option");
    expect(options.map((o) => o.title)).toEqual(["one general write route"]);
  });
});
