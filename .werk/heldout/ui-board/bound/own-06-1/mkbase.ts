import { createMap } from "../server/map/create";
await createMap(process.argv[2] as string);
