import { accept, add, check, finish, ok, project } from "./hd-lib-D.ts";
const p = project();
add(p, "a"); accept(p, "a");
add(p, "a1", "--parent", "a"); accept(p, "a1");
const why = "because";
const up = p.werk("link", "a1", "a", "--type", "depends_on", "--why", why);
check(up.code !== 0 && /ancestor/.test(up.all) && /already says/.test(up.all), `a1->a refused, ancestor + already stated (product says the tree, which is the refines link): ${up.code} ${up.all}`);
const down = p.werk("link", "a", "a1", "--type", "depends_on", "--why", why);
check(down.code !== 0 && /descendant/.test(down.all), `a->a1 refused, descendant: ${down.code} ${down.all}`);
const self = p.werk("link", "a1", "a1", "--type", "depends_on", "--why", why);
check(self.code !== 0 && /cannot depend on itself/.test(self.all), `a1->a1 refused, itself: ${self.code} ${self.all}`);
for (const id of ["a", "a1"]) {
	const s = p.show(id);
	check(!/depends_on/.test(s), `show ${id} lists no depends_on: ${s}`);
}
finish();
