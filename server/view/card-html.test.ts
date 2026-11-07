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

  test("a card page shows its title, why, body and the titles of its sub-cards", () => {
    const html = renderCard(map, "a") as string;
    expect(html).toContain("<h1>A</h1>");
    expect(html).toContain('data-part="why">w<');
    expect(html).toContain('<a href="/v/map/b">B &lt;b&gt;</a>');
    expect(html).toContain("Sub-cards (1)");
    expect(html).not.toContain("Ghost");
    expect(html).not.toContain('data-part="body"');
  });

  test("a card page links its parent and escapes its body", () => {
    const html = renderCard(map, "b") as string;
    expect(html).toContain('Up: <a href="/v/map/a">A</a>');
    expect(html).toContain('data-part="body">x &amp; y<');
    expect(html).not.toContain("Sub-cards");
  });

  test("a root has no parent line, and an unknown id has no page", () => {
    expect(renderCard(map, "what")).not.toContain('data-part="parent"');
    expect(renderCard(map, "zzz")).toBeUndefined();
  });

  test("the not-found page names the id, escaped, and links the home", () => {
    const html = renderNotFound("<x>");
    expect(html).toContain("Card not found");
    expect(html).toContain("<code>&lt;x&gt;</code>");
    expect(html).toContain('href="/v/map"');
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
    expect(html).toContain('<a href="/v/map/a">A</a>');
    expect(html).toContain('<a href="/v/map/r">R</a>');
  });

  test("with no children under how, the right column shows only that card", () => {
    const map = buildMap([{ type: "root_added", id: "how", title: "H", why: "h" }]);
    const how = renderHome(map).split('data-root="how"')[1] as string;
    expect(how).toContain("H</a>");
    expect(how).not.toContain("<ul>");
    expect(how).toContain("0 cards");
  });

  test("with no how card, the right column is empty", () => {
    const html = renderHome(buildMap());
    expect(html).toContain('data-root="how"><p data-part="empty">');
  });
});
