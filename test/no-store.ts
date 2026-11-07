// A map store over an empty log that takes no write, for a test of the server that reads no map.
import { foldLog } from "../server/map/fold";
import type { MapStore } from "../server/map/store";

export const noStore: MapStore = { dir: "", read: () => foldLog(""), write() {} };
