// The step needs a build started from the command line. The product has no such verb.
import { check, finish, project } from "./hd-lib.ts";
const p = project();
const r = p.werk("build");
console.log(r.all);
check(r.code === 0 && !/unknown verb|no verb|usage/i.test(r.all), "werk has a verb that starts a build");
const l = p.werk("ticket", "--help");
check(/build/.test(l.all), "ticket verb offers a build");
finish();
