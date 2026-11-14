import { check, finish, project, realCard } from "./bind-lib.ts";
const p = project();
realCard(p, "a");
realCard(p, "a1", ["--parent", "a"]);
realCard(p, "b");
realCard(p, "b1", ["--parent", "b"]);

const before = p.map();
const bare = p.werk("link", "a1", "b1", "--type", "depends_on");
check(bare.code === 1, `link without why exits 1, got ${bare.code}`);
check(/depends_on link needs a why/.test(bare.err + bare.out), `message says a depends_on link needs a why: ${bare.err}`);
check(p.map() === before, "the log has no new event after the refused link");

const first = "A1 places its labels on the grid that B1 defines.";
const second = "A1 reuses the grid spacing that B1 defines.";
check(p.werk("link", "a1", "b1", "--type", "depends_on", "--why", first).code === 0, "first link works");
check(p.werk("link", "a1", "b1", "--type", "depends_on", "--why", second).code === 0, "second link works");
const shown = p.show("a1");
check(/depends_on -> b1/.test(shown), `show a1 lists b1 under depends_on:\n${shown}`);
check(shown.includes(second), "the new reason is shown");
check(!shown.includes(first), "the first reason is not shown");
check((shown.match(/depends_on -> b1/g) ?? []).length === 1, "b1 is listed once");
finish();
