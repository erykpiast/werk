// Renders one React element two ways, for the tests of the shared presentational components.
// See #how-stack-shared-ui: the same component gives the same markup in the DOM and as a static string.
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

/** The markup of the element after it is rendered into the test DOM. */
export function domHtml(element: ReactElement): string {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(element));
  const html = host.innerHTML;
  act(() => root.unmount());
  host.remove();
  return html;
}

/** The markup of the element rendered to a static string, as the server does. */
export const staticHtml = (element: ReactElement): string => renderToStaticMarkup(element);

/** Both renderings of one element; a test asserts they are equal. */
export const bothHtml = (element: ReactElement) => ({
  dom: domHtml(element),
  server: staticHtml(element),
});
