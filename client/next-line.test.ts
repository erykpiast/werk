import { expect, test } from "bun:test";
import { nextOffer } from "./next-line";

test("a say or reply line gives its phrase, with straight or curly quotes", () => {
  expect(nextOffer('Done.\n\nNext: say "merge it"')).toBe("merge it");
  expect(nextOffer('Next: reply "ship it"')).toBe("ship it");
  expect(nextOffer("Next: say “merge it”")).toBe("merge it");
});

test("bold around the line or the label is ignored, and text after the closing quote too", () => {
  expect(nextOffer('Done.\n**Next: say "merge it"**')).toBe("merge it");
  expect(nextOffer('**Next:** say "merge it" and wait')).toBe("merge it");
  expect(nextOffer('Next: say "merge it"\n\n')).toBe("merge it");
});

test("only the last line counts, and another wording gives no button", () => {
  expect(nextOffer("Next: merge it")).toBeUndefined();
  expect(nextOffer('Next: say "a"\nand more')).toBeUndefined();
  expect(nextOffer('Next: say ""')).toBeUndefined();
  expect(nextOffer('Next: say "  "')).toBeUndefined();
  expect(nextOffer("")).toBeUndefined();
});
