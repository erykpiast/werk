// Puts the server's token and the project name into the page before any script runs.
// See #how-stack-islands and #proj-serve-trust.
import { escapeHtml } from "./html";

export function injectMeta(html: string, meta: { token: string; project: string }): string {
  const tags =
    `<meta name="werk-token" content="${escapeHtml(meta.token)}" />` +
    `<meta name="werk-project" content="${escapeHtml(meta.project)}" />`;
  const head = /<head[^>]*>/i.exec(html);
  if (!head) return tags + html;
  const at = head.index + head[0].length;
  return html.slice(0, at) + tags + html.slice(at);
}
