import { readFileSync } from "node:fs";
import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
p.card("session", ["--body", "A session is one login.", "--why", "People log in."]);
p.card("other");
const original = p.show("session");
need(p.werk("remove", "session", "--actor", "you").code === 0, "the person removes session");
const log = () => readFileSync(p.mapLog, "utf8");
const before = log();

const add = p.werk("add", "session", "--title", "New session card");
check(add.code !== 0 && add.all.includes("werk restore session"), `the add is refused and names werk restore session:\n${add.all}`);
const link = p.werk("link", "other", "session", "--type", "depends_on", "--why", "Needs it.");
check(link.code !== 0 && link.all.includes("werk restore session"), `the link is refused and names werk restore session:\n${link.all}`);
const show = p.werk("show", "session");
check(show.code !== 0 && show.all.includes("werk restore session"), `show fails and names werk restore session:\n${show.all}`);
check(log() === before, "the map has no new event from these refused actions");

need(p.werk("restore", "session").code === 0, "the person restores session");
check(p.show("session") === original, `show prints the card with its original words:\n${original}\n---\n${p.show("session")}`);
finish();
