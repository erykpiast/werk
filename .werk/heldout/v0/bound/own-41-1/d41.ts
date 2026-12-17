// v0/41 steps: the card obligation of a build, the decisions of a run, the decision cards and the run review,
// on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun d41.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { readRecords } from "@werk/fake-agent";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "d41-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const GO = join(work, "go");
const BOARD = join(proj, ".werk", "board.jsonl");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const many = (r: Step[]): Step[][] => Array.from({ length: 30 }, () => r);

const CARD = "agent-role";
const CARD_TITLE = "Each agent carries its role outside the prompt";
const T1 = `${CARD}/01`;
const T2 = `${CARD}/02`;

/** A builder step that waits until the test lets it go. The loop is bounded, so a stray one ends by itself. */
const hold: Step = { run: `i=0; while [ ! -f ${GO} ] && [ $i -lt 900 ]; do i=$((i+1)); sleep 0.1; done` };
const release = () => writeFileSync(GO, "go");

interface DecideOpts {
  ticket?: string;
  question?: string;
  options?: string[];
  chosen?: string;
  rule?: string;
  why?: string;
  review?: string;
  cards?: string[];
  basis?: string[];
  unchallenged?: string;
}
const q = (s: string) => JSON.stringify(s);
/** A builder's call that records a decision. It names the real map, because a builder's own `werk` works on a scratch map. */
function decide(o: DecideOpts = {}): Step {
  const options = o.options ?? ["Three — enough", "Five — a stuck ticket burns twice the passes"];
  const parts = [
    `WERK_REAL_MAP=1 werk decide ${o.ticket ?? T1}`,
    `--question ${q(o.question ?? "How many retries?")}`,
    ...options.map((x) => `--option ${q(x)}`),
    `--chosen ${q(o.chosen ?? "Three")}`,
    `--rule ${q(o.rule ?? "A payment is retried three times.")}`,
    `--why ${q(o.why ?? "Three is enough.")}`,
    `--review ${q(o.review ?? "A payment needs more than three tries")}`,
    ...(o.cards ?? [CARD]).map((c) => `--card ${c}`),
    ...(o.basis ?? []).map((b) => `--basis ${q(b)}`),
    ...(o.unchallenged === undefined ? [] : [`--unchallenged ${q(o.unchallenged)}`]),
  ];
  return { run: parts.join(" ") };
}
/** A builder's record of no new decision. The obligation of the build is the last one in the board log. */
const followed = (cards: string): Step => ({
  run: `ob=$(grep -o 'build-${CARD}-01-[0-9]*' ${BOARD} | tail -1); WERK_REAL_MAP=1 werk followed "$ob" --cards ${cards}`,
});

const play = (roles: Record<string, Step[][]>) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        grader: { replies: many([say([`criterion-1`, `card:${CARD}`, "scope"].map((i) => verdict(i, 5)).join("\n")), result(0.1)]) },
        reviewer: { replies: many([say("Nothing to report."), result(0.1)]) },
        "visual-judge": { replies: many([say("Nothing to report."), result(0.1)]) },
        ...Object.fromEntries(Object.entries(roles).map(([r, replies]) => [r, { replies }])),
      },
    }),
  );

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

async function werk(args: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env: { ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
}
async function ok(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function until<T>(read: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}

const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: ${CARD}\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function serve() {
  server = Bun.spawn([process.execPath, cli, "serve"], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = (server.stdout as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended before it served: ${seen}`);
    seen += dec.decode(value, { stream: true });
    const m = /serving .* at (http:\/\/\S+)/.exec(seen);
    if (m) {
      url = m[1] as string;
      break;
    }
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}

async function decidedCard(id: string, title: string, parent = "what") {
  await ok(["add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, "--who", "you", "--unchallenged", "no other way was weighed", "--actor", "you"]);
  await ok(["accept", id, "--actor", "you"]);
  await ok(["kill", id, "--form", "revisit", "--actor", "you"]);
  await ok(["status", id, "decided", "--actor", "you"]);
}

/** The decided card the tickets cite, more cards if asked, a spec, tickets, a target repository with a main line, and the tickets placed. */
async function project(tickets: Record<string, string>, targets: Record<string, string>, roles: Record<string, Step[][]>, more: [string, string][] = []) {
  play(roles);
  await serve();
  await decidedCard(CARD, CARD_TITLE);
  for (const [id, title] of more) await decidedCard(id, title);
  const plan = join(proj, ".werk", "plan", CARD);
  mkdirSync(join(plan, "tickets"), { recursive: true });
  for (const [n, t] of Object.entries(tickets)) writeFileSync(join(plan, "tickets", n), t);
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), Object.entries(targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join("\n"));
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await ok(["target", dir]);
  await ok(["ticket", "place", CARD]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const jsonl = (name: string): Ev[] => {
  const f = join(proj, ".werk", name);
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
const boardView = async () => {
  const r = await fetch(`${url}/api/board.list`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return ((await r.json()) as any).result;
};
const GREEN = { test: "true" };
const records = () => readRecords(scriptPath);
const prompts = (role: string) => records().filter((r) => r.kind === "message" && r.role === role).map((r) => String(r.text ?? ""));
const mapLog = () => readFileSync(join(proj, ".werk", "log.jsonl"), "utf8");

/** Starts `werk run --wait` without waiting for it. */
function startRun() {
  const p = Bun.spawn([process.execPath, cli, "run", CARD, "--wait"], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const done = Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]).then(([out, err, code]) => ({ out, err, code }));
  return { done, proc: p };
}
async function finish(run: ReturnType<typeof startRun>) {
  const r = await run.done;
  check(r.code === 0, `werk run ${CARD} --wait: exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
const openedFor = (ticket: string) => jsonl("board.jsonl").filter((e) => e.type === "board:obligation-opened" && e.id === ticket);

let failure: unknown;
try {
  if (scenario === "41.1") {
    await project({ "01-one.md": ticketText("One") }, GREEN, {
      builder: [[hold, decide({ question: "How does an agent get its role?", options: ["Outside the prompt — the role cannot be overwritten by task text", "In the prompt — one place to read"], chosen: "Outside the prompt", rule: "The role of an agent is set by its launch, not by its prompt text.", why: "A role in the prompt can be lost.", review: "An agent ignores its role" }), edit("one.txt", "1\n"), result()]],
    });
    const run = startRun();
    // The build starts: the obligation is open, and it names the ticket and the cited card.
    const opened = await until(() => openedFor(T1)[0], "an open card obligation in the decision log");
    check(Array.isArray(opened.cards) && (opened.cards as string[]).includes(CARD), `the obligation names the cited card: ${JSON.stringify(opened)}`);
    check(typeof opened.obligation === "string" && opened.obligation !== "", `the obligation has an id: ${JSON.stringify(opened)}`);
    let view = await boardView();
    const o = view.obligations.find((x: any) => x.id === opened.obligation);
    check(o && o.status === "open" && o.ticket === T1 && o.cards.includes(CARD), `the board shows the obligation open: ${JSON.stringify(view.obligations)}`);
    // No card on the map shows it.
    const id = String(opened.obligation);
    check(!mapLog().includes(id), "the map log holds the obligation");
    for (const c of [CARD, "what"]) check(!(await ok(["show", c])).includes(id), `card ${c} shows the obligation`);
    check(!(await ok(["search", "build"])).includes(id), "a search of the map finds the obligation");
    // The builder records a decision; the obligation shows as closed by it.
    release();
    await finish(run);
    const decided = jsonl("board.jsonl").filter((e) => e.type === "board:decided");
    check(decided.length === 1 && decided[0]?.obligation === id && decided[0]?.id === T1, `one decision names the obligation: ${JSON.stringify(decided)}`);
    const d = decided[0] as Ev;
    check(d.question === "How does an agent get its role?" && d.rule && d.why && d.review && d.card === CARD, `decision fields: ${JSON.stringify(d)}`);
    const opts = d.options as { label: string }[];
    check(opts.length === 2 && d.chosen === 0, `two options and the chosen place: ${JSON.stringify(d)}`);
    view = await boardView();
    const closed = view.obligations.find((x: any) => x.id === id);
    check(closed?.status === "decided" && closed.decisions === 1, `the obligation shows as closed by the decision: ${JSON.stringify(view.obligations)}`);
    check(view.decisions.length === 1 && view.decisions[0].ticket === T1 && view.decisions[0].obligation === id, `the board shows the decision of the ticket: ${JSON.stringify(view.decisions)}`);
    // The open ticket (its drawer) shows the decision: no screen for a ticket exists in this checkout.
    check(false, "UNBUILT: no ticket drawer shows the decision of its build; the client has no board view");
  } else if (scenario === "41.2") {
    await project({ "01-one.md": ticketText("One") }, GREEN, {
      builder: [
        [followed(CARD), { run: "sleep 60" }, result()],
        [hold, followed(CARD), edit("one.txt", "1\n"), result()],
      ],
    });
    const run1 = startRun();
    const first = await until(() => jsonl("board.jsonl").find((e) => e.type === "board:followed"), "the first build closes its obligation");
    const firstOb = String(first.obligation);
    check(openedFor(T1).length === 1 && openedFor(T1)[0]?.obligation === firstOb, `one obligation so far: ${JSON.stringify(openedFor(T1))}`);
    // The earlier build ends: a person stops the run.
    await werk(["run", CARD, "--stop"]);
    await run1.done;
    const afterStop = await boardView();
    check(afterStop.obligations.find((x: any) => x.id === firstOb)?.status === "followed", `the first obligation is closed: ${JSON.stringify(afterStop.obligations)}`);
    // A second build of the same ticket starts.
    const run2 = startRun();
    const second = await until(() => openedFor(T1)[1], "the second build opens its own obligation");
    check(second.obligation !== firstOb, `the second obligation has its own id: ${JSON.stringify(openedFor(T1))}`);
    const mid = await boardView();
    check(mid.obligations.find((x: any) => x.id === second.obligation)?.status === "open", `the second obligation is open: ${JSON.stringify(mid.obligations)}`);
    release();
    await finish(run2);
    const end = await boardView();
    const o2 = end.obligations.find((x: any) => x.id === second.obligation);
    check(o2?.status === "followed" && JSON.stringify(o2.followed) === JSON.stringify([CARD]), `the second obligation shows as closed, with the cited card followed: ${JSON.stringify(end.obligations)}`);
    check(end.obligations.find((x: any) => x.id === firstOb)?.status === "followed", "the first obligation stays closed");
    check(false, "UNBUILT: no ticket drawer shows the card that the build followed; the client has no board view");
  } else if (scenario === "41.2b") {
    // A builder exits with no decision and no record.
    await project({ "01-one.md": ticketText("One") }, GREEN, { builder: [[edit("one.txt", "1\n"), result()]] });
    await finish(startRun());
    const view = await boardView();
    const o = view.obligations.filter((x: any) => x.ticket === T1);
    check(o.length >= 1 && o.every((x: any) => x.status === "open" && x.decisions === 0 && x.followed.length === 0), `the obligation stays open: ${JSON.stringify(view.obligations)}`);
    check(view.decisions.length === 0, "no decision on the board");
    check(!jsonl("board.jsonl").some((e) => e.type === "board:followed" || e.type === "board:decided"), "the log records nothing");
    check(false, "UNBUILT: no ticket drawer shows that nothing was recorded; the client has no board view");
  } else if (scenario === "41.3") {
    const one = { options: ["Cap at 5 — a stuck ticket stops"], chosen: "Cap at 5", question: "How many passes does a ticket get?", rule: "A ticket gets at most five passes.", why: "Five passes is enough to fix a failure.", review: "A ticket needs more than five passes" };
    await project({ "01-one.md": ticketText("One") }, GREEN, {
      builder: [[decide(one), hold, decide({ ...one, unchallenged: "no other cap was weighed" }), edit("one.txt", "1\n"), result()]],
    });
    const run = startRun();
    await until(() => records().find((r) => r.kind === "run" && r.role === "builder"), "the builder's first call");
    const first = records().find((r) => r.kind === "run" && r.role === "builder") as Record<string, any>;
    check(first.code !== 0, `the one-option record is refused: ${JSON.stringify(first)}`);
    const text = String(first.text);
    check(text.includes("--unchallenged"), `the refusal names the statement: ${text}`);
    check(text.includes('werk decide agent-role/01 --question "How many passes does a ticket get?"') && text.includes('--option "Cap at 5 — a stuck ticket stops"') && text.includes('--unchallenged "<why no other option was weighed>"'), `the refusal prints the call that fixes it: ${text}`);
    let view = await boardView();
    check(view.decisions.length === 0 && !jsonl("board.jsonl").some((e) => e.type === "board:decided"), `the board shows no new decision: ${JSON.stringify(view.decisions)}`);
    release();
    await until(async () => (await boardView()).decisions.length === 1, "the decision with the statement");
    view = await boardView();
    check(view.decisions[0].unchallenged === "no other cap was weighed", `the board shows the decision: ${JSON.stringify(view.decisions)}`);
    await finish(run);
    const shown = await ok(["show", "agent-role-01-d1"]);
    check(shown.includes("no other cap was weighed"), `the proposed card carries the statement as written: ${shown}`);
  } else if (scenario === "41.4") {
    const RULE = "Two narrow routes, not one general write route";
    await project({ "01-one.md": ticketText("One"), "02-two.md": ticketText("Two", "1") }, GREEN, {
      builder: [
        [decide({ question: "How many write routes?", options: [`${RULE} — each route has one job`, "One general write route — fewer routes"], chosen: RULE, rule: RULE, why: "A narrow route is easy to check.", review: "A third write is needed" }), edit("one.txt", "1\n"), result()],
        [hold, edit("two.txt", "2\n"), result()],
      ],
    });
    const run = startRun();
    await until(() => openedFor(T2)[0], "the second build starts");
    await until(() => prompts("builder").length >= 2, "the second builder's prompt");
    const builder = prompts("builder");
    check(builder.length === 2, `two builders launched: ${builder.length}`);
    check(!builder[0]?.includes(RULE), "the first prompt holds no decision");
    check(builder[1]?.includes(RULE), `the prompt of the second builder holds the decision: ${builder[1]}`);
    // The decision is not a card that a person must accept yet.
    check(!mapLog().includes(RULE), "the map log holds the decision while the run goes on");
    const r = await werk(["show", "agent-role-01-d1"]);
    check(r.code !== 0, `no decision card exists yet: ${r.out}`);
    const view = await boardView();
    check(view.decisions.length === 1 && view.decisions[0].rule === RULE, `the board shows the decision: ${JSON.stringify(view.decisions)}`);
    release();
    await finish(run);
    const graders = prompts("grader");
    check(graders.length >= 2, `graders launched: ${graders.length}`);
    check(!graders[0]?.includes(RULE), "the first grader holds no decision");
    check(graders.at(-1)?.includes(RULE), `the prompt of the grader of the second build holds the decision: ${graders.at(-1)}`);
    check(false, "UNBUILT: no ticket view or plan view draws the decision like a card while the run goes on; the client has no board view");
  } else if (scenario === "41.5") {
    const RULE = "Two narrow routes, not one general write route";
    const BASIS = "scope-card";
    const DUP = "dup-card";
    const review = [
      { run: `werk discard ${DUP}` },
      { run: `werk add routes-rework --title "A write goes through a narrow route." --why "The rework of the repeated card." --parent ${CARD}` },
      { run: `werk propose ${BASIS} --title "Scope is set by a narrow route" --why "A card of the run contradicts the old words."` },
      say(
        [
          `{"group": "Routes", "card": "agent-role-01-d1", "sentence": "Two narrow routes carry writes.", "change": "kept"}`,
          `{"group": "Routes", "card": "routes-rework", "sentence": "The rework of the repeated card.", "change": "merged: discarded #${DUP}, proposed #routes-rework"}`,
          `{"group": "Scope", "card": "${BASIS}", "sentence": "An amend is proposed for the scope card.", "change": "moved under a new group"}`,
        ].join("\n"),
      ),
      result(0.1),
    ];
    await project(
      { "01-one.md": ticketText("One") },
      GREEN,
      {
        builder: [
          [
            decide({
              question: "How many write routes?",
              options: ["One general write route — fewer routes", `${RULE} — each route has one job`],
              chosen: RULE,
              rule: RULE,
              why: "A narrow route is easy to check.",
              review: "A third kind of write is needed",
              cards: [CARD, BASIS],
              basis: [`${BASIS} — the scope of a route comes from it`],
            }),
            { run: `WERK_REAL_MAP=1 werk add ${DUP} --title "Scope of a route" --why "Repeats the scope card." --parent ${CARD}` },
            edit("one.txt", "1\n"),
            result(),
          ],
        ],
        "run-review": [review],
      },
      [[BASIS, "Scope of a route"]],
    );
    const acceptedBefore = jsonl("log.jsonl").filter((e) => e.type === "map:accepted").length;
    const run = startRun();
    const out = await finish(run);
    // The decision became a proposed card.
    const id = "agent-role-01-d1";
    const shown = await ok(["show", id]);
    const wire = async (name: string, body: unknown) => ((await (await fetch(`${url}/api/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as any).result;
    const s = await wire("map.show", { id });
    check(s.card.ghost === true, `the card is proposed: ${shown}`);
    check(s.card.title === RULE, `titled by the rule: ${s.card.title}`);
    check(s.card.parent === CARD, `under the card it refines: ${s.card.parent}`);
    check(s.card.status === "decided" && s.card.who === "you", `decided, with the person as decider: ${JSON.stringify(s.card)}`);
    const dep = (s.links as any[]).find((l) => l.type === "depends_on" && JSON.stringify(l).includes(BASIS));
    check(dep && JSON.stringify(dep).includes("the scope of a route comes from it"), `depends_on the basis card with the reason: ${JSON.stringify(s.links)}`);
    check(JSON.stringify(s.card.kills).includes("A third kind of write is needed"), `kill criterion: ${JSON.stringify(s.card.kills)}`);
    const optionTitles = (s.proof.options as any[]).map((o) => o.title);
    check(optionTitles.length === 1 && optionTitles[0] === "One general write route", `only the rejected option is listed: ${JSON.stringify(s.proof.options)}`);
    // The run review: the repeated card is gone, a reworked card is proposed, a contradicted card has a proposed amend.
    const prompt = prompts("run-review")[0] ?? "";
    check(prompt.includes(`#${DUP}`) && prompt.includes(`#${id}`), `the review is told of the run's cards: ${prompt}`);
    check((await werk(["show", DUP])).code !== 0, "the repeated card is discarded");
    const rework = await wire("map.show", { id: "routes-rework" });
    check(rework.card.ghost === true && rework.card.parent === CARD, `a reworked card is proposed in its place: ${JSON.stringify(rework.card)}`);
    const basisShown = await ok(["show", BASIS]);
    check(/^pending: a change/m.test(basisShown) && basisShown.includes("{+narrow +}"), `the contradicted card shows a proposed amend: ${basisShown}`);
    // The digest.
    for (const text of [out, (await werk(["gate", "agent-role.r1"])).out]) {
      check(/## Cards the run proposed\n### Routes\n- #agent-role-01-d1: Two narrow routes carry writes\. \(kept\)/.test(text), `the digest lists thematic groups, one sentence each: ${text}`);
      check(text.includes("(merged: discarded #dup-card, proposed #routes-rework)"), `the digest says what was merged: ${text}`);
      check(/The review discarded #dup-card; proposed #routes-rework; proposed an amend of #scope-card\./.test(text), `the digest lists the review's writes: ${text}`);
    }
    // The review ended before G2 opened; it accepted nothing.
    const ended = jsonl("board.jsonl").find((e) => e.type === "board:run-ended");
    const discard = jsonl("log.jsonl").find((e) => e.id === DUP && /discard/.test(e.type));
    check(!ended || !discard || String(discard.at) <= String(ended.at), `the review wrote before the gate opened: ${JSON.stringify({ ended, discard })}`);
    check(/G2 of run \S+ is open/.test(out), `the gate is open: ${out}`);
    const acceptedAfter = jsonl("log.jsonl").filter((e) => e.type === "map:accepted").length;
    check(acceptedAfter === acceptedBefore, `the review accepted no card: ${acceptedBefore} -> ${acceptedAfter}`);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  server?.kill();
  const pid = (() => {
    const f = join(proj, ".werk", "core.json");
    return existsSync(f) ? Number(/"pid":(\d+)/.exec(readFileSync(f, "utf8"))?.[1]) : 0;
  })();
  if (pid) try { process.kill(pid, "SIGTERM"); } catch {}
  if (!failure) rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.log(String((failure as Error).message ?? failure));
  process.exit(1);
}
process.exit(0);
