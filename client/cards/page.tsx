// The page of one card: its parts in a column, in the order of the card page. See #ui-card-page.
import type { ReactNode } from "react";
import { Html } from "./html";

export function CardPage({
  id,
  up,
  children,
}: {
  id: string;
  up?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article data-view="card" data-card={id}>
      {up}
      {children}
    </article>
  );
}

/** The link to the parent card above the hero. */
export function UpLink({ href, titleHtml }: { href: string; titleHtml: string }) {
  return (
    <p data-part="parent" className="mb-2 text-sm text-muted">
      {"Up: "}
      <a href={href}>
        <Html html={titleHtml} />
      </a>
    </p>
  );
}
