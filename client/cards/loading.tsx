// The placeholder drawn while a card read runs: the shape of the card page, with no text.
// See #how-ui-states. It has a hero, a kill row and a grid of tiles, so the page does not jump
// when the read lands.
import { cn } from "../lib/utils";

const BAR = "rounded bg-surface-sunken";

function Bar({ className }: { className: string }) {
  return <div aria-hidden className={cn(BAR, "animate-pulse", className)} />;
}

export function CardLoading() {
  return (
    <article
      data-view="loading"
      aria-busy="true"
      aria-label="Loading the card"
      className="grid gap-4"
    >
      <div data-part="skeleton-hero" className="grid gap-2 rounded-md border border-border p-3">
        <Bar className="h-5 w-2/3" />
        <Bar className="h-3 w-full" />
        <Bar className="h-3 w-5/6" />
      </div>
      <div data-part="skeleton-kill" className="rounded-md border border-border p-3">
        <Bar className="h-3 w-3/4" />
      </div>
      <div data-part="skeleton-tiles" className="grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="grid gap-2 rounded-md border border-border p-3">
            <Bar className="h-4 w-3/4" />
            <Bar className="h-3 w-full" />
          </div>
        ))}
      </div>
    </article>
  );
}
