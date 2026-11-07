import { describe, expect, test } from "bun:test";
import {
  applyAll,
  buildMap,
  confirm,
  decidedCard,
  dependsOn,
  reopen,
} from "../../../test/map-build";
import { rederived } from "./rederived";

describe("rederived", () => {
  const map = () =>
    buildMap([...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a"), reopen("a")]);

  test("bad input is refused", () => {
    expect(rederived.check(map(), { type: "rederived", id: "", confirm: [] })).toContain("card id");
    expect(rederived.check(map(), { type: "rederived", id: "b", confirm: "a" })).toContain(
      "lists card ids",
    );
    expect(rederived.check(map(), { type: "rederived", id: "b", confirm: [1] })).toContain(
      "lists card ids",
    );
  });

  test("a card with a mark confirms and the mark ends", () => {
    const m = map();
    expect(rederived.check(m, confirm("b", ["a"]))).toContain("basis does not hold");
    applyAll(m, [{ type: "status_set", id: "a", status: "decided" }, confirm("b", ["a"])]);
    expect(m.nodes.get("b")?.confirmedAt).toBeGreaterThan(0);
  });

  test("apply of an unknown card does nothing", () => {
    const m = map();
    rederived.apply(m, confirm("zz", []));
    expect(m.nodes.get("zz")).toBeUndefined();
  });
});
