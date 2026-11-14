import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
p.decided("s");
p.card("s1", ["--parent", "s"]);
p.decided("l", [{ to: "s", why: "L needs S." }]);
const r = p.werk("remove", "s", "--actor", "you");
need(r.code === 0, `the person removes S: ${r.all}`);
check(p.werk("show", "s").code !== 0 && p.werk("show", "s1").code !== 0, "S and S1 leave the map");
const removed = p.werk("removed").out;
check(/^s /m.test(removed) && /s1/.test(removed), `removed lists S and S1:\n${removed}`);
const l = p.show("l");
check(/card l /.test(l), `L stays in the map:\n${l}`);
check(!/depends_on -> s(?! \[held\])/.test(l), `the link from L to S is not shown as live:\n${l}`);

const back = p.werk("restore", "s");
need(back.code === 0, `the person restores S: ${back.all}`);
check(/parent: what/.test(p.show("s")), `S is back under its old parent:\n${p.show("s")}`);
check(/parent: s\b/.test(p.show("s1")), `S1 is back under S:\n${p.show("s1")}`);
check(/depends_on -> s(?! \[held\])/.test(p.show("l")), `the link from L to S is live again:\n${p.show("l")}`);
const none = p.werk("removed").out;
check(/nothing is removed/.test(none), `removed lists nothing:\n${none}`);
finish();
