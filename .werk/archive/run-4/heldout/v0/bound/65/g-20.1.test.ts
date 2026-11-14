import { expect, test } from "bun:test";
import { lstatSync } from "node:fs";
import { delimiter, join } from "node:path";
import { allRoles, buildPass } from "./g-20-lib.ts";
import { card, withHome, withMap } from "./g-lib.ts";

test("20.1 an agent in another project runs werk and reaches that project's map", () =>
  withMap((shop) =>
    withHome(async (home) => {
      await card(shop, "shop-card", "A card of the shop");
      const agent = allRoles(shop);
      await buildPass(shop, { ...home.env, ...agent.env });
      const launch = agent.launches().find((l) => l.kind === "launch" || l.kind === undefined);
      expect(launch, "no agent was started").toBeDefined();
      const path = (launch?.path ?? "") as string;
      const first = path.split(delimiter)[0] as string;
      expect(lstatSync(join(first, "werk")).isFile()).toBe(true);
      const listed = Bun.spawnSync([join(first, "werk"), "show", "shop-card"], { cwd: shop, env: { ...process.env, PATH: path } });
      expect(listed.stdout.toString()).toContain("A card of the shop");
      // The person's own terminal has no launcher named werk from werk.
      expect((process.env.PATH ?? "").split(delimiter)).not.toContain(first);
    }),
  ));
