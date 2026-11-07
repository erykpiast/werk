// An element whose content is HTML that the Markdown renderer produced and escaped.
// See #ui-render. It is the one place a card component sets HTML, so the rule is read once.
import type { HTMLAttributes } from "react";

export type HtmlProps = Omit<
  HTMLAttributes<HTMLElement>,
  "children" | "dangerouslySetInnerHTML"
> & {
  as?: "span" | "div";
  html: string;
};

export function Html({ as = "span", html, ...rest }: HtmlProps) {
  const Element = as;
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the renderer escapes raw HTML in card text
  return <Element {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
}
