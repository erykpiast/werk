import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { freshProject } from "../../test/project";
import { openBoard } from "../board/store";
import { AnswerRefused, proposeAnswers } from "../map/propose-answers";
import { openStore } from "../map/store";
import { cardIdOf, proposeDecisions } from "./decision-cards";

const project = freshProject();
const mapDir = () => join(project.dir, ".werk");

async function setUp() {
  for (const id of ["a", "b"]) {
    await project.call(["add", id, "--title", id.toUpperCase()]);
    await project.call(["who", id, "me"]);
    await project.call(["kill", id, "--form", "revisit"]);
    await project.call(["status", id, "decided"]);
    await project.call(["accept", id, "--actor", "you"]);
  }
  const board = await openBoard(mapDir());
  board.write([
    { type: "ticket_planned", id: "s/1", title: "T" },
    {
      type: "decision_recorded",
      id: "s/1",
      question: "Q?",
      options: [{ label: "Lose", why: "worse" }, { label: "Win" }],
      chosen: 1,
      rule: "Win.",
      why: "Safer.",
      review: "A ticket needs more.",
      refines: "a",
      basis: [{ card: "b", why: "takes B's shape" }],
    },
  ]);
  return { board, map: await openStore(mapDir()) };
}

describe("proposeDecisions", () => {
  test("a decision becomes one decided ghost with a rejected option, held links and a kill criterion", async () => {
    const { board, map } = await setUp();
    expect(await proposeDecisions(map, () => true)).toEqual(["s-1-d1"]);
    const { nodes, links } = map.read().map;
    const card = nodes.get("s-1-d1");
    expect(card).toMatchObject({
      title: "Win.",
      parent: "a",
      ghost: true,
      status: "decided",
      who: "you",
    });
    expect(card?.kill?.[0]?.words.text).toBe("A ticket needs more.");
    const option = nodes.get("s-1-d1:opt0");
    expect(option).toMatchObject({ kind: "option", title: "Lose", whyNot: "worse" });
    expect(nodes.has("s-1-d1:opt1")).toBe(false);
    expect(links.find((l) => l.type === "depends_on" && l.from === "s-1-d1")).toMatchObject({
      to: "b",
      why: "takes B's shape",
    });
    expect(board.read().board.decisions?.[0]?.card).toBe("s-1-d1");
  });

  test("a one-option decision copies its unchallenged statement onto the decided card", async () => {
    const { map, board } = await setUp();
    board.write([
      {
        type: "decision_recorded",
        id: "s/1",
        question: "Q2?",
        options: [{ label: "Only" }],
        chosen: 0,
        rule: "Only.",
        why: "Nothing else fits.",
        review: "Another answer appears.",
        refines: "a",
        basis: [],
        unchallenged: "no other answer fits",
      },
    ]);
    await proposeDecisions(map, () => true);
    expect(map.read().map.nodes.get("s-1-d2")).toMatchObject({
      status: "decided",
      unchallenged: "no other answer fits",
    });
  });

  test("a decision that already has a card is not proposed again", async () => {
    const { map } = await setUp();
    await proposeDecisions(map, () => true);
    expect(await proposeDecisions(map, () => true)).toEqual([]);
  });

  test("a decision whose id is in the map stops the conversion with an error naming it", async () => {
    const { map } = await setUp();
    await project.call(["add", cardIdOf("s/1 d1"), "--title", "Taken", "--parent", "a"]);
    await expect(proposeDecisions(map, () => true)).rejects.toThrow("s-1-d1");
  });

  test("the ticket filter leaves the decisions of other tickets", async () => {
    const { map } = await setUp();
    expect(await proposeDecisions(map, (t) => t === "other/1")).toEqual([]);
  });
});

describe("proposeAnswers", () => {
  test("an answer with no parent goes under the root, decided by the given decider", async () => {
    await setUp();
    const map = await openStore(mapDir());
    proposeAnswers(map, [{ id: "x", title: "X", why: "w" }], "a", "me");
    expect(map.read().map.nodes.get("x")).toMatchObject({ parent: "a", who: "me", ghost: true });
  });

  test("a refused answer leaves nothing of itself in the log", async () => {
    await setUp();
    const map = await openStore(mapDir());
    const bad = { id: "y", title: "Y", why: "w", basis: [{ card: "nope", why: "r" }] };
    expect(() => proposeAnswers(map, [bad], "a", "you")).toThrow(AnswerRefused);
    expect(map.read().map.nodes.has("y")).toBe(false);
  });

  test("an id twice in one list is refused before anything is written", async () => {
    await setUp();
    const map = await openStore(mapDir());
    const one = { id: "z", title: "Z", why: "w" };
    expect(() => proposeAnswers(map, [one, one], "a", "you")).toThrow("node z exists");
    expect(map.read().map.nodes.has("z")).toBe(false);
  });
});
