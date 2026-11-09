// The ranges of ports that the trees of a run hold. See #build-tree-ports.
// Pure: it holds the table of ranges and touches no socket.

export type PortRange = { first: number; last: number };

export type PortPool = {
  /** The range of a tree: a new one when the tree holds none, the same one when it already does. */
  allocate: (tree: string) => PortRange;
  /** Frees the range of a tree. A tree with no range is ignored. */
  release: (tree: string) => void;
  /** The ranges held now, by tree. */
  held: () => ReadonlyMap<string, PortRange>;
};

export const DEFAULT_POOL: PortRange = { first: 41000, last: 45999 };
export const DEFAULT_BLOCK = 100;

/** A pool of ranges of `block` ports each, cut from `pool`. A freed range is given out again. */
export function createPortPool(pool: PortRange = DEFAULT_POOL, block = DEFAULT_BLOCK): PortPool {
  const held = new Map<string, PortRange>();
  const slots = Math.floor((pool.last - pool.first + 1) / block);
  return {
    allocate(tree) {
      const have = held.get(tree);
      if (have) return have;
      const used = new Set([...held.values()].map((range) => range.first));
      for (let slot = 0; slot < slots; slot += 1) {
        const first = pool.first + slot * block;
        if (used.has(first)) continue;
        const range = { first, last: first + block - 1 };
        held.set(tree, range);
        return range;
      }
      throw new Error(`No free range of ${block} ports in ${pool.first} to ${pool.last}`);
    },
    release(tree) {
      held.delete(tree);
    },
    held: () => held,
  };
}

/** The settings that carry a range into a check or an agent session. */
export function portEnv(range: PortRange): Record<string, string> {
  return { WERK_PORT_FIRST: String(range.first), WERK_PORT_LAST: String(range.last) };
}

/** The pool of the running process: every tree of every run in it draws from this one. */
export const treePorts = createPortPool();
