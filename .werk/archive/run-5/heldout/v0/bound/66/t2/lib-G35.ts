import { check, finish, need, project } from "./lib.ts";
export { check, finish, need, project };
/** The step starts a build of a ticket: the product needs a build operation (verb). */
export function needBuildVerb() {
	const p = project();
	const r = p.werk("build", "v0/01");
	const all = r.out + r.err;
	need(!/unknown|not a verb|no such|usage/i.test(all) && r.code === 0, `no build operation in the product: werk build -> exit ${r.code}: ${all.slice(0, 200)}`);
	return p;
}
