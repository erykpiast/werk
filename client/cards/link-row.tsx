// A neighbour list of a card page: one row per linked node, with the reason on the link.
// See #ui-card-links. A row whose link is held carries a pending mark; a long reason wraps in its row.
import { cn } from "../lib/utils";
import { ReasonMark } from "./diff";
import { Html } from "./html";

export type LinkDetail =
  | { kind: "reason"; html: string }
  /** A new reason that waits for the person's accept: the old one shows struck. */
  | { kind: "pending"; old: string; next: string }
  /** The words of an evidence node, in place of a reason. */
  | { kind: "evidence"; text: string };

export type LinkRowProps = {
  href: string;
  id: string;
  titleHtml: string;
  held: boolean;
  detail?: LinkDetail;
};

export function LinkRow(props: LinkRowProps) {
  const { detail } = props;
  return (
    <li
      data-part="link-row"
      {...(props.held ? { "data-held": "" } : {})}
      className={cn(
        "flex list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-md border border-transparent px-2 py-1",
        props.held && "border-dashed border-mark-proposed",
      )}
    >
      <span data-part="link-title" className="min-w-0 break-words">
        <a data-part="link" href={props.href}>
          <span data-part="id" className="font-mono">
            {`#${props.id}`}
          </span>
        </a>{" "}
        <Html html={props.titleHtml} />
      </span>
      {props.held ? (
        <span data-part="pending" className="text-xs text-mark-proposed">
          pending
        </span>
      ) : null}
      {detail?.kind === "reason" ? (
        <Html
          data-part="reason"
          className="min-w-0 basis-full break-words text-muted"
          html={detail.html}
        />
      ) : null}
      {detail?.kind === "pending" ? (
        <span
          data-part="reason"
          data-pending-reason=""
          className="min-w-0 basis-full break-words text-muted"
        >
          <ReasonMark old={detail.old} next={detail.next} />
        </span>
      ) : null}
      {detail?.kind === "evidence" ? (
        <span
          data-part="evidence-text"
          className="min-w-0 basis-full whitespace-pre-wrap break-words text-muted"
        >
          {detail.text}
        </span>
      ) : null}
    </li>
  );
}

/** A list under its heading; the page leaves out a list with no rows. */
export function LinkSection({
  part,
  heading,
  rows,
}: {
  part: string;
  heading: string;
  rows: LinkRowProps[];
}) {
  return (
    <section data-part={part}>
      <h2 className="mb-1 mt-4 text-[13px] font-semibold">{heading}</h2>
      <ul className="grid gap-0.5 p-0">
        {rows.map((row) => (
          <LinkRow key={row.id} {...row} />
        ))}
      </ul>
    </section>
  );
}
