// The card actions island of the hero corner: the ✓ that accepts and the ✕ with its one
// confirmation. See #ui-accept-btn, #ui-remove-btn and #ui-page-writes. These two writes are the
// only writes of the page.
import { useState } from "react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

/** What the server says a card allows, read from the island's host element. */
export type ActionsInfo = {
  id: string;
  /** What the ✓ accepts: a ghost, a pending change of words or a pending removal. */
  accept?: "ghost" | "change" | "removal";
  /** The ✕ is offered for this kind of node. */
  remove?: "card" | "option";
  /** The direct children, and the cards a removal with the whole subtree takes (the card too). */
  children: number;
  subtree: number;
  parent?: { id: string; title: string };
};

export type WriteResult = { ok: true } | { ok: false; error: string };

/** Sends one write of the page, with the server's token. */
export type Write = (path: string, body?: unknown) => Promise<WriteResult>;

export type Done = { removed: boolean; parent?: string };

const ACCEPTS = ["ghost", "change", "removal"];

export function readActions(el: Element): ActionsInfo {
  const get = (name: string) => el.getAttribute(`data-${name}`) ?? undefined;
  const accept = get("accept");
  const remove = get("remove");
  const parent = get("parent");
  return {
    id: get("card") ?? "",
    ...(accept !== undefined && ACCEPTS.includes(accept)
      ? { accept: accept as ActionsInfo["accept"] }
      : {}),
    ...(remove === "card" || remove === "option" ? { remove } : {}),
    children: Number(get("children") ?? 0),
    subtree: Number(get("subtree") ?? 1),
    ...(parent === undefined
      ? {}
      : { parent: { id: parent, title: get("parent-title") ?? parent } }),
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function CardActions(props: {
  info: ActionsInfo;
  send: Write;
  /** Called after a write the server took, so the page can read the map again. */
  onDone: (done: Done) => void;
}) {
  const { info, send, onDone } = props;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const path = (verb: string) => `/api/${verb}/${encodeURIComponent(info.id)}`;

  async function run(write: Promise<WriteResult>, done: Done) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await write;
      if (result.ok) {
        setConfirming(false);
        onDone(done);
      } else setError(result.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const up = info.parent === undefined ? {} : { parent: info.parent.id };
  const accept = () => run(send(path("accept")), { removed: info.accept === "removal", ...up });
  const remove = (reparent: boolean) =>
    run(send(path("remove"), { reparent }), { removed: true, ...up });

  const lifted = info.parent !== undefined && info.children > 0;
  return (
    <div data-part="actions" className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        {info.accept !== undefined && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-action="accept"
            data-removal={info.accept === "removal" ? "" : undefined}
            aria-label={info.accept === "removal" ? "Accept the removal" : "Accept"}
            disabled={busy}
            onClick={accept}
          >
            ✓
          </Button>
        )}
        {info.remove !== undefined && !confirming && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-action="remove"
            aria-label="Remove"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            ✕
          </Button>
        )}
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming} modal={false}>
        <DialogContent inline data-part="confirm" className="mt-1 text-sm">
          <DialogHeader>
            <DialogTitle>
              {info.children > 0 ? "Remove this card?" : `Remove this ${info.remove}?`}
            </DialogTitle>
            <DialogDescription data-part="question">
              {info.children > 0
                ? `It has ${count(info.children, "child", "children")}.`
                : "Nothing else is taken with it."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col items-stretch">
            {info.children > 0 ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  data-answer="subtree"
                  disabled={busy}
                  onClick={() => remove(false)}
                >
                  Remove the card and its whole subtree ({count(info.subtree, "card", "cards")})
                </Button>
                {lifted && info.parent && (
                  <Button
                    type="button"
                    size="sm"
                    data-answer="only"
                    disabled={busy}
                    onClick={() => remove(true)}
                  >
                    Remove only the card and move {count(info.children, "child", "children")} up to{" "}
                    {info.parent.title} (1 card)
                  </Button>
                )}
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                data-answer="plain"
                disabled={busy}
                onClick={() => remove(false)}
              >
                Remove
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-answer="cancel"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {error !== undefined && (
        <span data-part="error" role="alert" className="text-sm text-mark-removal">
          {error}
        </span>
      )}
    </div>
  );
}
