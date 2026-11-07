import { expect, test } from "bun:test";
import { nextOffers } from "./next-line";

test("a say or reply line gives its phrase, with straight, curly or backtick quotes", () => {
  expect(nextOffers('Done.\n\nNext: say "merge it"')).toEqual(["merge it"]);
  expect(nextOffers('Next: reply "ship it"')).toEqual(["ship it"]);
  expect(nextOffers("Next: say “merge it”")).toEqual(["merge it"]);
  expect(nextOffers("Next: say `merge it`")).toEqual(["merge it"]);
  expect(nextOffers('Next: tell me "go" or answer with "stop"')).toEqual(["go", "stop"]);
  expect(nextOffers('Next: reply with "ship it"')).toEqual(["ship it"]);
});

test("bold around the line, the label or the quote is ignored", () => {
  expect(nextOffers('Done.\n**Next: say "merge it"**')).toEqual(["merge it"]);
  expect(nextOffers('**Next:** say "merge it" and wait')).toEqual(["merge it"]);
  expect(nextOffers('Next: say **"merge it"**\n\n')).toEqual(["merge it"]);
});

test("several quoted phrases joined by or give one reply each, in order", () => {
  expect(nextOffers('Next: reply "go, 1" or "go, 2".')).toEqual(["go, 1", "go, 2"]);
  expect(nextOffers('Next: say "a", "b" or "c"')).toEqual(["a", "b", "c"]);
  expect(nextOffers('Next: say "a", or "b"')).toEqual(["a", "b"]);
});

test("a list after an asking word takes bare numbers and capital letters too", () => {
  expect(nextOffers('Next: say 1, 2 or "decide"')).toEqual(["1", "2", "decide"]);
  expect(nextOffers("Next: reply A or B")).toEqual(["A", "B"]);
  expect(nextOffers("Next: say yes")).toEqual([]);
});

test("a quote after a later or is a reply once the line offers one", () => {
  expect(nextOffers('Next: say "merge it", or "later"')).toEqual(["merge it", "later"]);
  expect(nextOffers('Next: say "merge it", then wait or "later"')).toEqual(["merge it", "later"]);
  expect(nextOffers('Next: say "merge it" or click "Accept" or "Reject"')).toEqual(["merge it"]);
  expect(nextOffers('Next: wait or "later"')).toEqual([]);
});

test("a click or say after a comma offers only what follows the asking word", () => {
  expect(nextOffers('Next: click ✓ on the card, or say "next".')).toEqual(["next"]);
  expect(nextOffers('Next: click "Accept"')).toEqual([]);
});

test("two or more bare numbers or capital letters after pick or choose give a button each", () => {
  expect(nextOffers("Next: pick 1, 2 or 3.")).toEqual(["1", "2", "3"]);
  expect(nextOffers("Next: pick option A or B")).toEqual(["A", "B"]);
  expect(nextOffers("Next: choose A, B")).toEqual(["A", "B"]);
  expect(nextOffers("Next: pick option A.")).toEqual([]);
  expect(nextOffers("Next: pick 1")).toEqual([]);
  expect(nextOffers('Next: pick "a" or "b"')).toEqual([]);
  expect(nextOffers('Next: choose "merge it"')).toEqual([]);
});

test("an asking word must start a clause", () => {
  expect(nextOffers('So the title should say "paused".')).toEqual([]);
  expect(nextOffers('Next: the title should say "paused"')).toEqual([]);
  expect(nextOffers('Next: wait, then say "go"')).toEqual(["go"]);
  expect(nextOffers('Next: wait and reply "go"')).toEqual(["go"]);
  expect(nextOffers('Next: wait. Say "go"')).toEqual(["go"]);
});

test("a phrase with no letter or digit adds nothing, and a duplicate collapses", () => {
  expect(nextOffers('Next: say "✓"')).toEqual([]);
  expect(nextOffers('Next: say "  "')).toEqual([]);
  expect(nextOffers('Next: say "!" or "go"')).toEqual(["go"]);
  expect(nextOffers('Next: say "go" or reply "go"')).toEqual(["go"]);
});

test("only the last line counts, and another wording gives no button", () => {
  expect(nextOffers("Next: merge it")).toEqual([]);
  expect(nextOffers('Next: say "a"\nand more')).toEqual([]);
  expect(nextOffers('Next: say ""')).toEqual([]);
  expect(nextOffers("")).toEqual([]);
});
