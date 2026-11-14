import { done, ok, planned, project, seedBoard, werk } from "./lib-g5.ts";
const p = project();
seedBoard(p, [planned("app/02")]);
const r = werk(p, ["change-request", "app/02", "--class", "plan", "--found", "review", "--why", "the card is silent on empty input"]);
ok(r.code !== 0 && /app\/02 is (ready|not done)|not done/.test(r.all), "refused, app/02 is not done: " + r.code + " " + r.all);
const l = werk(p, ["change-request", "app/02", "--list"]);
ok(!/miss/.test(l.out), "the list shows no record: " + l.all);
done();
