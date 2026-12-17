// The helpers of b_common, with the page token read from the current view address (/map).
export * from "./b_common";
import { root as _root } from "./b_common";

export async function tokenOf(base: string): Promise<string> {
  const html = await (await fetch(`${base}/map/what`)).text();
  const m = /<meta name="werk-token" content="([^"]+)"/.exec(html);
  if (!m) throw new Error("the page holds no token");
  return m[1] as string;
}
void _root;
