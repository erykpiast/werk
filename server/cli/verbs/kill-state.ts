// Records the state of one kill criterion, by its number. See #agents-cli-review and #map-kill.
import { Refused, register } from "../registry";

register({
  verb: "kill-state",
  summary: "Record a kill criterion's state by number: monitored, unmonitored or fired",
  positionals: [
    { name: "id", kind: "id" },
    { name: "n", kind: "text" },
    { name: "state", kind: "text" },
  ],
  flags: [{ name: "detail", kind: "text" }],
  run(call, io, ctx) {
    const { id, n, state } = call.positionals as { id: string; n: string; state: string };
    if (!/^\d+$/.test(n)) throw new Refused("a criterion number is a whole number from 1");
    const detail = call.flags.detail;
    ctx.map.write([
      {
        type: "kill_state_set",
        id,
        n: Number(n),
        state,
        ...(detail === undefined ? {} : { detail }),
      },
    ]);
    io.out(`#${id}: kill criterion ${n} is ${state}`);
    return 0;
  },
});
