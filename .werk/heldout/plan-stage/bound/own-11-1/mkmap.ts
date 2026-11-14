import { resolve } from "node:path";
const { createMap } = await import(resolve(import.meta.dirname, "../server/map/create"));
await createMap(process.cwd());
