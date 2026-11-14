// Helpers of the held-out steps of build/26: one `werk build` of ticket app/1 with scripted agents, a stored
// held-out step (and optionally a kept test) seeded the way an earlier run leaves them.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keptDir } from "../server/pipeline/held-out-run";
import { type Ctx, edit, launches, okReply, result, setup, werk } from "./lib-bind";
import { readSteps, writeSteps } from "../server/pipeline/step-author";

export { boardEvents, cleanup, launches, werk } from "./lib-bind";
export type { Ctx } from "./lib-bind";
export { edit };

export const reply = (...steps: object[]) => okReply(...steps);
const judged = (payload: object) => [{ event: { ...result(), result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 12 }, () => item);

/** The report of a binder: bound tests are the files it wrote, the rest is named in the entries. */
export const report = (entries: object[]) => ({ event: { ...result(), result: JSON.stringify({ steps: entries }) } });

export const WRONG_PASSWORD =
  "Given a person is on the sign-in page\nWhen the person signs in with a wrong password\nThen the person sees an error and stays on the sign-in page";

/** A test that is green only when page.txt says what the step wants. Base has no page.txt, so it is red there. */
export const needsPage = (word: string) =>
  `import { existsSync, readFileSync } from "node:fs";\nconst ok = existsSync("page.txt") && readFileSync("page.txt", "utf8").trim() === ${JSON.stringify(word)};\nconsole.log(ok ? "PAGE_OK" : "PAGE_WRONG");\nprocess.exit(ok ? 0 : 1);\n`;
export const alwaysGreen = "console.log('GREEN_ALWAYS');\nprocess.exit(0);\n";

export type Scenario = {
  prefix: string;
  steps: { id: string; text: string }[];
  kept?: Record<string, string>;
  builder: object[][];
  binder?: object[][];
};

export async function scenario(s: Scenario): Promise<Ctx> {
  const c = await setup(s.prefix, {
    makefile: "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\ne2e:\n\t@bun $(E2E_ARGS)\n",
  });
  for (const argv of [
    ["add", "a", "--title", "Thing", "--why", "w", "--status", "open", "--who", "you"],
    ["accept", "a", "--actor", "you"],
  ]) {
    const r = werk(c, ...argv);
    if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${r.err}${r.out}`);
  }
  // Commit the e2e target the way the setup made the Makefile: the setup already committed it.
  writeSteps(c.map, { ticket: "app/1", steps: s.steps.map((x) => ({ id: x.id, text: x.text, cards: {} })) });
  if (s.kept) {
    const dir = keptDir(c.map, "app/1");
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(s.kept)) writeFileSync(join(dir, name), text);
  }
  agents(c, s.builder, s.binder ?? []);
  return c;
}

export function agents(c: Ctx, builder: object[][], binder: object[][]) {
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: {
          replies: many(
            judged({
              verdicts: [
                { line: "c1", score: 4, gap: "" },
                { line: "scope", score: 5, gap: "" },
              ],
            }),
          ),
        },
        reviewer: { replies: many(judged({ findings: [] })) },
        binder: { replies: binder },
        "step-author": { replies: [judged({ steps: [] })] },
      },
    }),
  );
}

export const heldOutEvents = (events: Record<string, any>[]) => events.filter((e) => e.type === "held_out_result");
export const builderMessages = (c: Ctx) =>
  launches(c).filter((l) => l.type === "message" && l.role === "builder").map((l) => l.text as string);
export const binderLaunches = (c: Ctx) => launches(c).filter((l) => l.type === "launch" && l.role === "binder");
export const storedSteps = (c: Ctx) => readSteps(c.map, "app/1")?.steps ?? [];
export const keptText = (c: Ctx, id: string) => readFileSync(join(keptDir(c.map, "app/1"), `${id}.e2e.ts`), "utf8");
