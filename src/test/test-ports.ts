/**
 * #build-tree-ports: the ports of werk's own tests. When the run gives the tree a range, the
 * first port of it is in WERK_PORT_FIRST, and every test server takes a port from there, so two
 * trees never ask for the same one. With no range the old fixed ports hold: 4941 is the browser
 * test server, 4942 to 4949 belong to the behaviour tests (see harness.ts).
 */
const FIXED_FIRST = 4941

/** The port `offset` places above the first one: 0 is the browser test server. */
export function testPort(offset: number, env: Record<string, string | undefined> = process.env): number {
  const first = Number(env.WERK_PORT_FIRST)
  return (Number.isInteger(first) && first > 0 ? first : FIXED_FIRST) + offset
}
