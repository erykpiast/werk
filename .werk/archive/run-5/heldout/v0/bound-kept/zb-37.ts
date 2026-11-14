// The steps of v0/37 start with "the person runs the build". This probe looks for that verb in this checkout's command line.
import { check, finish, project } from "./zb-lib.ts";
const p = project();
const r = p.werk("build");
check(!/unknown verb|usage: werk <verb>/i.test(r.all), `this checkout has no build verb: ${r.all.trim().split("\n")[0]}`);
finish();
