// Lists what is out of the map. See #agents-cli-propose and #map-restore.
import { register } from "../registry";

register({
  verb: "removed",
  summary: "List every removal in force and the nodes it took",
  run(_call, io, ctx) {
    const { map } = ctx.read();
    if (map.removals.size === 0) {
      io.out("nothing is removed");
      return 0;
    }
    for (const removal of map.removals.values()) {
      const [head, ...rest] = removal.taken.map((t) => t.node);
      const root = removal.taken.find((t) => t.node.id === removal.id)?.node ?? head;
      io.out(`#${removal.id}  ${root?.title ?? ""}`);
      for (const node of rest)
        if (node.id !== removal.id) io.out(`    with #${node.id}  ${node.title}`);
    }
    return 0;
  },
});
