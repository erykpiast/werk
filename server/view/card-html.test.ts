import { describe, expect, test } from "bun:test";
import { buildMap, openCard } from "../../test/map-build";
import { renderCard, renderHome, renderNotFound } from "./card-html";

describe("renderCard", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "b", kind: "card", title: "B <b>", why: "w", parent: "a", body: "x & y" },
    { type: "accepted", id: "b" },
    { type: "added", id: "g", kind: "card", title: "Ghost", why: "w", parent: "a" },
  ]);

  test("a card page opens with the hero, then the kill rows, then the sub-card tiles", () => {
    const html = renderCard(map, "a") as string;
    expect(html).toContain('<h1 data-depth="1"');
    expect(html).toMatch(/<span class="min-w-0">A<\/span><\/h1>/);
    expect(html).toMatch(/data-part="why"[^>]*><p>w<\/p>/);
    expect(html).toMatch(/<a class="[^"]*\btile\b[^"]*" href="\/map\/b"/);
    expect(html).toContain("B &lt;b&gt;");
    expect(html).toContain("Sub-cards (2, 1 proposed)");
    expect(html).toContain("Ghost");
    expect(html).not.toContain('data-part="body"');
  });

  test("a card page holds no script, so the hero, the kill rows and the tiles never hydrate", () => {
    const html = renderCard(map, "a") as string;
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/\son[a-z]+=/);
  });

  test("a card page links its parent and escapes its body", () => {
    const html = renderCard(map, "b") as string;
    expect(html).toContain('Up: <a href="/map/a"><span>A</span></a>');
    expect(html).toMatch(/data-part="body"[^>]*><p>x &amp; y<\/p>/);
    expect(html).not.toContain("Sub-cards");
  });

  test("a root has no parent line, and an unknown id has no page", () => {
    expect(renderCard(map, "what")).not.toContain('data-part="parent"');
    expect(renderCard(map, "zzz")).toBeUndefined();
  });

  test("the not-found page names the id, escaped, and links the home", () => {
    const html = renderNotFound("<x>");
    expect(html).toContain("Card not found");
    expect(html).toContain(">&lt;x&gt;</code>");
    expect(html).toContain('href="/map"');
  });
});

describe("renderHome", () => {
  test("the home shows what and how with their counts and children", () => {
    const map = buildMap([
      ...openCard("a"),
      { type: "root_added", id: "how", title: "H", why: "h" },
      ...openCard("r", "how"),
    ]);
    const html = renderHome(map);
    expect(html.indexOf('data-root="what"')).toBeLessThan(html.indexOf('data-root="how"'));
    expect(html).toContain("1 card<");
    expect(html).toMatch(/<a [^>]*\bhref="\/map\/a"/);
    expect(html).toMatch(/<a [^>]*\bhref="\/map\/r"/);
  });

  test("with no children under how, the right column shows only that card", () => {
    const map = buildMap([{ type: "root_added", id: "how", title: "H", why: "h" }]);
    const how = renderHome(map).split('data-root="how"')[1] as string;
    expect(how).toContain("H</span></a>");
    expect(how).not.toContain('data-part="tiles"');
    expect(how).toContain("0 cards");
  });

  test("with no how card, the right column is empty", () => {
    const html = renderHome(buildMap());
    expect(html).toMatch(/data-root="how"[^>]*><p data-part="empty"/);
  });
});

describe("the page order", () => {
  test("hero, kill criteria, sub-cards, options, in that order", () => {
    const map = buildMap([
      ...openCard("a"),
      ...openCard("b", "a"),
      { type: "added", id: "a:opt0", kind: "option", title: "O", why: "w", whyNot: "n" },
      { type: "accepted", id: "a:opt0" },
      { type: "linked", from: "a:opt0", to: "a", link: "alternative_to", why: "" },
    ]);
    const html = renderCard(map, "a") as string;
    const at = (part: string) => html.indexOf(`data-part="${part}"`);
    expect(at("hero")).toBeLessThan(at("kill"));
    expect(at("kill")).toBeLessThan(at("sub-cards"));
    expect(at("sub-cards")).toBeLessThan(at("options"));
  });
});
