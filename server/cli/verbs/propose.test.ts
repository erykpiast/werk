import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
const person = "--actor";

function real(id: string, parent = "what", extra: string[] = []) {
  run(
    "add",
    id,
    "--title",
    id.toUpperCase(),
    "--parent",
    parent,
    "--body",
    "One.\n\nTwo.",
    ...extra,
  );
  expect(run("accept", id, person, "you").code).toBe(0);
}

/** A decided card with one option and a kill criterion, decided by you. */
function decidedQ(id = "q") {
  real(id, "what", ["--who", "you"]);
  run("add", `${id}:o`, "--kind", "option", "--title", "O", "--why_not", "no");
  run("accept", `${id}:o`, person, "you");
  run("link", `${id}:o`, id, "--type", "alternative_to");
  run("kill", id, "--form", "revisit");
  const result = run("status", id, "decided");
  expect(result.err).toBe("");
}

describe("propose", () => {
  test("ops that leave a block out exit 1 and print it; a bad quote shows as removed plus new", () => {
    real("a");
    const left = run("propose", "a", "--ops", JSON.stringify([{ tag: "kept", old: "One." }]));
    expect(left.code).toBe(1);
    expect(left.err).toContain("Two.");
    const ok = run(
      "propose",
      "a",
      "--ops",
      JSON.stringify([
        { tag: "kept", old: "One." },
        { tag: "elaborated", old: "Two.", new: "Two, more." },
        { tag: "elaborated", old: "Nope.", new: "Fresh." },
      ]),
    );
    expect(ok.code).toBe(0);
    const shown = run("show", "a").out;
    expect(shown).toContain("[-Two.-] {+Two, more.+}");
    expect(shown).toContain("[-Nope.-]");
    expect(shown).toContain("{+Fresh.+}");
    expect(run("propose", "a", "--why", "again").code).toBe(1);
    expect(run("discard", "a").code).toBe(0);
    expect(run("show", "a").out).not.toContain("pending change");
  });

  test("the amend: who decides me on Q keeps Q decided and marks D stale as amended", () => {
    decidedQ();
    real("d", "what", ["--who", "me"]);
    run("link", "d", "q", "--type", "depends_on", "--why", "d takes the price of q");
    run("kill", "d", "--form", "revisit");
    expect(run("status", "d", "decided").code).toBe(0);
    expect(run("propose", "q", "--who", "me", "--why", "The seller decides.").code).toBe(0);
    expect(run("show", "q").out).toContain("who: [-you-] {+me+}");
    expect(run("accept", "q", person, "you").code).toBe(0);
    expect(run("show", "q").out).toContain("status: decided");
    const stale = run("stale", "d").out;
    expect(stale).toContain("STALE from #q, amended");
    expect(stale).toContain("The seller decides.");
  });

  test("removing the last option of a decided card is refused until another option exists", () => {
    decidedQ("k");
    const gone = run("remove", "k:o", person, "you");
    expect(gone.code).toBe(1);
    expect(gone.err).toContain("last option");
    expect(run("remove", "k:o").code).toBe(1);
    expect(run("unlink", "k:o", "k", "--type", "alternative_to").code).toBe(1);
    run("add", "k:o2", "--kind", "option", "--title", "O2", "--why_not", "no");
    run("accept", "k:o2", person, "you");
    run("link", "k:o2", "k", "--type", "alternative_to");
    expect(run("remove", "k:o", person, "you").code).toBe(0);
  });

  test("the link-reason worked example", () => {
    real("c");
    run("add", "b", "--title", "B", "--parent", "what", "--who", "me");
    run("accept", "b", person, "you");
    run("link", "b", "c", "--type", "depends_on", "--why", "A death counts against the cap");
    const direct = run("link", "b", "c", "--type", "depends_on", "--why", "A dead pass is free");
    expect(direct.code).toBe(1);
    expect(direct.err).toContain("propose");
    expect(run("propose", "b", "--why-c", "A dead pass is free").code).toBe(0);
    const shown = run("show", "b").out;
    expect(shown).toContain("[-A death counts against the cap-] {+A dead pass is free+}");
    expect(run("propose", "b", "--why-zz", "x").code).toBe(1);
    run("accept", "b", person, "you");
    expect(run("show", "b").out).toContain("why: A dead pass is free");
  });

  test("the removal worked example", () => {
    real("l");
    expect(run("remove", "l").code).toBe(0);
    expect(run("show", "l").out).toContain("pending removal");
    expect(run("removed").out).toContain("nothing is removed");
    expect(run("propose", "l", "--why", "x").code).toBe(1);
    expect(run("accept", "l", person, "you").code).toBe(0);
    expect(run("show", "l").code).toBe(1);
    expect(run("restore", "l").code).toBe(0);
    expect(run("show", "l").out).not.toContain("pending");
    run("remove", "l");
    expect(run("discard", "l").code).toBe(0);
    expect(run("show", "l").out).not.toContain("pending");
    expect(readFileSync(project.logPath, "utf8")).toContain("removal_proposed");
  });
});
