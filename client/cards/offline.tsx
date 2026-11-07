// The line over the view while the server cannot be reached. See #how-ui-states and #map-views-read.
export function Offline() {
  return (
    <p
      role="status"
      data-part="offline"
      className="m-4 mb-0 rounded-md border border-mark-stale bg-mark-stale-bg px-3 py-2 text-sm text-mark-stale"
    >
      The server cannot be reached. This page reconnects on its own and draws the card again.
    </p>
  );
}
