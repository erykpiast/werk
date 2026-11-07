// Changes the title of an open or proto card in place. See #agents-cli-write.
import { register } from "../registry";

register({
  verb: "retitle",
  summary: "Change the title of an open or proto card; a ghost or a decided card refuses",
  positionals: [
    { name: "id", kind: "id" },
    { name: "title", kind: "text" },
  ],
  run(call, io, ctx) {
    const { id, title } = call.positionals as { id: string; title: string };
    ctx.map.write([{ type: "retitled", id, title }]);
    io.out(`#${id} is retitled`);
    return 0;
  },
});
