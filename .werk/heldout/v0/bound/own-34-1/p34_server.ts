// Listens on the given port, then writes its pid to the ready file. It writes nothing when the port is in use.
import { writeFileSync } from "node:fs";
Bun.listen({ hostname: "127.0.0.1", port: Number(process.argv[2]), socket: { data() {} } });
writeFileSync(process.argv[3] as string, `${process.pid}\n`);
setInterval(() => {}, 1000);
