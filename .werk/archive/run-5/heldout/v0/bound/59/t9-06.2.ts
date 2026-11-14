import { done, ok, project, werk } from "./t9-lib.ts";
import { real, show } from "./t9-libB.ts";

const p = project();
real(p, "a");
real(p, "a1", "a");
const up = werk(p, ["link", "a1", "a", "--type", "depends_on", "--why", "w"]);
ok(
	up.code === 1 && /ancestor/.test(up.all) && /already says/.test(up.all),
	`child to ancestor refused: ${up.code} ${up.all}`,
);
const down = werk(p, ["link", "a", "a1", "--type", "depends_on", "--why", "w"]);
ok(
	down.code === 1 && /descendant/.test(down.all),
	`ancestor to child refused: ${down.code} ${down.all}`,
);
const self = werk(p, [
	"link",
	"a1",
	"a1",
	"--type",
	"depends_on",
	"--why",
	"w",
]);
ok(
	self.code === 1 && /itself/.test(self.all),
	`self link refused: ${self.code} ${self.all}`,
);
ok(!/depends_on/.test(show(p, "a")), "a lists no depends_on link");
ok(!/depends_on/.test(show(p, "a1")), "a1 lists no depends_on link");
done();
