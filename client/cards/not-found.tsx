// The page that says the map holds no card with the id. See #ui-routes.
export function NotFound({ id, home }: { id: string; home: string }) {
  return (
    <article data-view="not-found" className="grid gap-2">
      <h1 className="text-lg font-semibold">Card not found</h1>
      <p className="break-words">
        {"The map holds no card "}
        <code className="font-mono">{id}</code>
        {"."}
      </p>
      <p>
        <a href={home}>Back to the home</a>
      </p>
    </article>
  );
}
