// The composer draft across a reload. See #how-dev-loop: before a reload signal the page stashes the
// draft in the tab's session storage, and the composer takes it back after the reload.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function draftKey(project: string): string {
  return `werk.draft:${project}`;
}

/** Keeps a draft. An empty draft keeps nothing. */
export function stashDraft(store: Store, project: string, draft: string): void {
  if (draft === "") store.removeItem(draftKey(project));
  else store.setItem(draftKey(project), draft);
}

/** Takes the stashed draft out of the store, or "" when there is none. */
export function takeDraft(store: Pick<Storage, "getItem" | "removeItem">, project: string): string {
  const draft = store.getItem(draftKey(project)) ?? "";
  store.removeItem(draftKey(project));
  return draft;
}
