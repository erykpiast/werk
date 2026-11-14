// The Build button of a decided card's hero. It is enabled only when the plan scope's first tier holds
// no open and no proto card; otherwise it stays visible, grey, and links each blocking card. A press is a
// write with the server's token. See #ui-build-button.
import { useEffect, useState } from "react";
import type { SubtreeState } from "../../server/board/subtree-run";
import type { BuildGate } from "../../server/ticket/build-gate";
import { pathOf } from "../place";
import { Button } from "../ui/button";
import { BlockedBy, type Send } from "./subtree-run";

export const buildPath = (subtree: string) => `/api/subtree-build/${encodeURIComponent(subtree)}`;

/** How long the button waits for the board to show the started plan before it can be pressed again. */
const ASKED_MS = 15000;

export function BuildControl({
  subtree,
  gate,
  send,
  blocked,
}: {
  subtree: string;
  gate: BuildGate;
  send: Send;
  /** The run in progress on the subtree or an ancestor; the button stays visible and disabled. */
  blocked?: SubtreeState["blocked"];
}) {
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), ASKED_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  async function press() {
    setBusy(true);
    setError(undefined);
    try {
      const result = await send(buildPath(subtree));
      if (result.ok) setAsked(true);
      else setError(result.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-part="build"
      data-subtree={subtree}
      data-enabled={gate.enabled ? "" : undefined}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
    >
      <Button
        type="button"
        size="sm"
        data-action="build"
        disabled={!gate.enabled || busy || asked || blocked !== undefined}
        onClick={press}
      >
        Build
      </Button>
      {asked ? (
        <span data-part="build-started" className="min-w-0 break-words text-muted">
          The build started.
        </span>
      ) : null}
      {blocked === undefined ? null : <BlockedBy blocked={blocked} />}
      {gate.blockers.length === 0 ? null : (
        <span data-part="build-blockers" className="min-w-0 break-words text-mark-stale">
          Decide first:{" "}
          {gate.blockers.map((b, i) => (
            <span key={b.id}>
              {i === 0 ? "" : ", "}
              <a
                href={pathOf({ kind: "card", id: b.id })}
                data-blocker={b.id}
                title={b.id}
                className="underline"
              >
                {b.title}
              </a>
            </span>
          ))}
        </span>
      )}
      {error === undefined ? null : (
        <span data-part="error" role="alert" className="min-w-0 break-words text-mark-removal">
          {error}
        </span>
      )}
    </div>
  );
}
