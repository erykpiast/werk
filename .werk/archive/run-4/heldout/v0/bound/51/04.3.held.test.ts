import { expect, test } from "bun:test";
import { logLines, withMap, werk } from "./bind-lib.ts";
import { realCard } from "./held-lib.ts";

const WHY = "The email states the window that the refund rule sets.";

test("04.3 a link between two ghosts is held until both are accepted", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "refund-window", "--title", "Refund window");
    await werk(dir, "add", "refund-email", "--title", "Refund email");
    const link = await werk(dir, "link", "refund-email", "refund-window", "--type", "depends_on", "--why", WHY);
    expect(link.code).toBe(0);
    const held = (await werk(dir, "show", "refund-email")).out;
    expect(held).toMatch(/depends_on -> refund-window.*held/);
    expect(held).toContain(WHY);
    // The person accepts the ghosts.
    const accept = async (id: string) => {
      const r = await werk(dir, "accept", id, "--actor", "you");
      if (r.code !== 0) throw new Error(`the person cannot accept '${id}': exit ${r.code}: ${r.out}${r.err}`.trim());
    };
    await accept("refund-window");
    expect((await werk(dir, "show", "refund-email")).out).toMatch(/depends_on -> refund-window.*held/);
    await accept("refund-email");
    const live = (await werk(dir, "show", "refund-email")).out;
    expect(live).toContain("depends_on -> refund-window");
    expect(live).not.toMatch(/held/);
    const un = await werk(dir, "unlink", "refund-email", "refund-window", "--type", "depends_on");
    expect(un.code).toBe(0);
    expect((await werk(dir, "show", "refund-email")).out).not.toContain("refund-window");
    expect(logLines(dir).some((l) => l.includes('"linked"'))).toBe(true);
  }));
void realCard;
