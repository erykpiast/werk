import { expect, test } from "bun:test";
import { delimiter } from "node:path";
import { fakeAgent, sh, MAIN, withHome } from "./bind2-lib.ts";
import { scratch, shop, ticketFile } from "./bind2-20-lib.ts";

test("20.1 an agent in another project runs werk and reaches that project's map", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = await shop(root);
      const id = ticketFile(dir);
      const agent = fakeAgent(root, { builder: { replies: [[{ event: { type: "result" } }]] } });
      const run = await sh(dir, MAIN, ["build", id], { ...home.env, ...agent.env });
      expect(run.code, `${run.out}${run.err}`).toBe(0);
      const launch = agent.launches().find((l) => l.role === "builder");
      expect(launch, "a builder pass started").toBeDefined();
      // The first folder on the agent's PATH holds a launcher named werk.
      const first = (launch?.path ?? "").split(delimiter)[0] ?? "";
      expect(await Bun.file(`${first}/werk`).exists()).toBe(true);
      // The launcher reaches the map of Shop.
      const added = Bun.spawnSync(["git", "-C", dir, "status"]);
      expect(added.exitCode).toBe(0);
      const seen = Bun.spawnSync([`${first}/werk`, "show"], { cwd: dir, env: { ...process.env, ...home.env } });
      expect(seen.stdout.toString()).toContain("card what");
      // The person's own terminal has no launcher named werk from werk.
      const found = Bun.spawnSync(["sh", "-c", "command -v werk"], { env: { ...process.env, ...home.env } });
      expect(found.stdout.toString()).not.toContain(home.dir);
    }),
  ));
