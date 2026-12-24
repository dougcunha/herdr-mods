// The live sessions. Each connection has 1 "meta" session for each database (tree, structure), and each SQL editor
// has its own session, which owns its transaction.

import { fail } from "./values.mjs";

const IDLE_MS = Number(process.env.DB_CLIENT_IDLE_MS) || 10 * 60_000;

export function createSessions({ store, drivers, secret, onRefused = () => {}, onRollback = () => {} }) {
  const live = new Map(); // key -> { key, connection, database, session, driver, jobs, used, tx }
  const opening = new Map();

  async function open(key, id, database, role) {
    const c = store.connection(id), driver = drivers.get(c.driver);
    if (!drivers.ready(driver)) throw fail(`The packages of ${driver.name} are not installed yet.`, "NEEDS_INSTALL", { driver: driver.id });
    const config = { ...Object.fromEntries(driver.fields.filter((f) => f.default !== undefined).map((f) => [f.id, f.default])), ...c.values, readOnly: c.readOnly, password: await secret(c) };
    if (database) config.database = database;
    let session;
    try { session = await driver.connect(config, { load: drivers.loader(driver) }); } catch (e) {
      if (e.code === "LOGIN") onRefused(c);
      throw e;
    }
    const s = { key, connection: id, database: database ?? null, role, driver, config, session, jobs: 0, used: Date.now(), tx: false };
    live.set(key, s);
    return s;
  }
  async function get(key, id, database, role) {
    const s = live.get(key);
    if (s && s.connection === id && s.database === (database ?? null)) { s.used = Date.now(); return s; }
    if (s) await close(key);
    if (!opening.has(key)) opening.set(key, open(key, id, database, role).finally(() => opening.delete(key)));
    return opening.get(key);
  }
  async function close(key) {
    const s = live.get(key);
    if (!s) return;
    live.delete(key);
    if (s.jobs) await Promise.resolve(s.session.cancel()).catch(() => {});
    if (s.tx) await s.session.run(s.driver.dialect.tx.rollback).catch(() => {});
    await Promise.resolve(s.session.close()).catch(() => {});
  }
  const keyOf = (id, database) => `meta:${id}:${database ?? ""}`;

  return {
    live, close,
    driverOf: (c) => drivers.get(c.driver),
    meta: (id, database) => get(keyOf(id, database), id, database, "meta"),
    editor: (tab, id, database) => get(`tab:${tab}`, id, database, "editor"),
    find: (tab) => live.get(`tab:${tab}`) ?? null,
    /** Runs `fn(session)` and marks the session as in use. A lost connection is closed, so the next call opens it again. */
    async use(s, fn) {
      s.jobs++;
      // 1 call at a time: a driver such as tedious cannot run 2 requests on a connection.
      const before = s.queue;
      let free;
      s.queue = new Promise((r) => { free = r; });
      await before;
      try { return await fn(s.session); } catch (e) {
        if (e.code === "CONNECT") { live.delete(s.key); s.tx = false; Promise.resolve(s.session.close()).catch(() => {}); }
        throw e;
      } finally { free(); s.jobs--; s.used = Date.now(); }
    },
    closeWhere: async (test) => { for (const s of [...live.values()]) if (test(s)) await close(s.key); },
    /** Closes the sessions without use. An open transaction rolls back, and `onRollback` tells the person. */
    async sweep(now = Date.now()) {
      for (const s of [...live.values()]) {
        if (s.jobs || now - s.used < IDLE_MS) continue;
        if (s.tx) onRollback(s);
        await close(s.key);
      }
    },
    busy: () => [...live.values()].some((s) => s.jobs),
    openTransactions: () => [...live.values()].filter((s) => s.tx).map((s) => ({ tab: s.key.replace(/^tab:/, ""), connection: s.connection, database: s.database })),
    isConnected: (id) => [...live.values()].some((s) => s.connection === id),
  };
}
