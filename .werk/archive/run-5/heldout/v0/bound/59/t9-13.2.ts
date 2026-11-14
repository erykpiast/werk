import { card, chat, show, spoken } from "./t9-d-lib.ts";
import { done, ok, project, werk } from "./t9-lib.ts";

const p = project();
card(p, "layout");
const rows = Array.from({ length: 10 }, (_, i) => spoken(`filler ${i}`));
rows[3] = spoken("We pick a grid.");
rows[7] = spoken("the grid wins, and the grid is faster.");
rows[9] = spoken("aaa");
chat(p, "design", rows);
const before = Bun.file(p.log).size;

const a = werk(p, ["quote", "layout", "design", "grid"]);
ok(a.code !== 0 && /2 messages/.test(a.all), `"grid" is refused with 2 messages: ${a.all}`);
const b = werk(p, ["quote", "layout", "design", "the grid"]);
ok(b.code !== 0 && /2 matches/.test(b.all), `"the grid" is refused with 2 matches: ${b.all}`);
const c = werk(p, ["quote", "layout", "design", "aa"]);
ok(c.code !== 0 && /2 matches/.test(c.all), `"aa" is refused with 2 matches: ${c.all}`);
ok(!/:ex/.test(show(p, "layout")), "layout shows no excerpt");
ok(Bun.file(p.log).size === before && !/"quoted"/.test(await Bun.file(p.log).text()), "the map has no new excerpt");
done();
