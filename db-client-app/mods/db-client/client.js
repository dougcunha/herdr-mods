// The helper of this mod (helper/server.mjs).

import { createHelper } from "./helper-client.js";

export const { rpc, dataFolder } = createHelper({ data: "db-client", server: "mods/db-client/helper/server.mjs" });
