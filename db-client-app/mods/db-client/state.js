// The state that every copy of the workbench in this window shares: a move from the modal to a tab keeps it.
// The open tabs, favorites and saved queries are also in the helper (workspace.json), for a restart and PowerDock.

import { shared, setShared } from "herdr";

export const MOD = "db-client";

export const S = {
  ready: false, problem: null, // the helper: { code, message }
  drivers: [], connections: [], agents: [],
  open: new Set(), // the open nodes of the tree
  data: new Map(), // node id -> its loaded children
  loading: new Set(), errors: new Map(), failed: new Map(), // failed: when the columns of a database could not be read
  tabs: [], active: null, favorites: [], queries: [],
  runs: new Map(), // tab id -> the job of an SQL editor
  tables: new Map(), // tab id -> the page of a table
  search: null, // { text, busy, found, skipped }
  treeWidth: 280, split: 0.45,
};

export const PLACES = ["modal", "window", "tab"];
export const place = () => { const v = shared("db-client.place"); return PLACES.includes(v) ? v : "modal"; };
export const setPlace = (v) => setShared("db-client.place", v === "modal" ? null : v);
export const agent = () => { const v = shared("db-client.agent"); return S.agents.includes(v) ? v : S.agents[0] ?? null; };
export const maxRows = () => { const n = Number(shared("db-client.maxRows")); return n >= 100 && n <= 200_000 ? n : 10_000; };

export const connection = (id) => S.connections.find((c) => c.id === id) ?? null;
export const driver = (id) => S.drivers.find((d) => d.id === id) ?? null;
export const driverOf = (id) => driver(connection(id)?.driver);
/** The name of the database that a snapshot belongs to, or null. A snapshot is read-only. */
export const snapshotOf = (id, database) => (S.data.get(id) ?? []).find((d) => d.name === database)?.snapshotOf ?? null;
/** The name of a snapshot without the name of its database, which is above it: 2 long names look the same when they are cut. */
export const snapshotLabel = (d) => (d.name.startsWith(`${d.snapshotOf}_`) ? `…${d.name.slice(d.snapshotOf.length + 1)}` : d.name);
export const dialectOf = (id) => driverOf(id)?.dialect ?? {};
export const activeTab = () => S.tabs.find((x) => x.id === S.active) ?? null;
export const uid = () => Math.random().toString(36).slice(2, 10);

/** The database that a connection opens first: the one of the form, else the usual one of the driver. */
export const homeDatabase = (id) => {
  const c = connection(id), d = driver(c?.driver);
  if (!c || d?.features?.databases === false) return null;
  return c.values.database || (S.data.get(id) ?? []).find((x) => /^(master|postgres)$/.test(x.name))?.name || null;
};
/** The key of the objects of a database. A driver with 1 database uses "" for it. */
export const dbKey = (id, database) => `${id}|${database ?? ""}`;
/** True for an object with columns and rows. */
export const hasRows = (o) => ["table", "view", "materialized view"].includes(o.kind);
export const objectName = (o) => (o.schema ? `${o.schema}.${o.name}` : o.name);
