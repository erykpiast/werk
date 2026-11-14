import { check, finish, need, project, spoken } from "./bb-E-lib.ts";

const p = project();
const rows: object[] = [];
for (let i = 0; i < 10; i++) rows.push(spoken(`filler ${i} text`));
rows[3] = spoken("We pick a grid.");
rows[7] = spoken("the grid wins, and the grid is faster.");
rows[9] = spoken("aaa");
p.chat("design", rows);
need(p.run("add", "layout", "--title", "Layout", "--why", "w").code === 0, "add card");
const before = p.map();

let r = p.run("quote", "layout", "design", "grid");
check(r.code !== 0 && /2 messages/.test(r.err), `grid: want a refusal with "2 messages": ${r.all}`);
r = p.run("quote", "layout", "design", "the grid");
check(r.code !== 0 && /2 matches in M\d+/.test(r.err), `the grid: want a refusal with 2 matches in one message: ${r.all}`);
r = p.run("quote", "layout", "design", "aa");
check(r.code !== 0 && /2 matches/.test(r.err), `aa: want a refusal with 2 matches: ${r.all}`);

const card = p.run("show", "layout").out;
check(!/excerpt|:ex\d/.test(card), `card shows an excerpt:\n${card}`);
check(p.map() === before, "the map log changed");
check(!/"quoted"/.test(p.map()), "a quoted event exists");
check(p.run("show", "layout:ex1").code !== 0, "layout:ex1 exists");
finish();
