import { done, ok, project, werk } from "./t9-lib.ts";
import { planned, seedBoard } from "./t9-f-lib.ts";
const p = project();
seedBoard(p, [planned("app/02")]);
let r = werk(p, ["change-request", "app/02", "--class", "plan", "--found", "review", "--why", "the card is silent on empty input"]);
ok(r.code !== 0 && /not done|finished build/i.test(r.all), `refused, not done: ${r.code} ${r.all}`);
r = werk(p, ["change-request", "app/02", "--list"]);
ok(!/plan miss|build miss|record 1/i.test(r.out), `no record: ${r.out}`);
done();
