// Runs SQL text as a job. The mod starts it, asks for its state, and reads the rows page by page.

import crypto from "node:crypto";
import { dangers, split, statementAt, writes } from "../sql-text.js";
import { fail, short } from "./values.mjs";

const KEEP_MS = 30 * 60_000;

export function createJobs({ sessions, store }) {
  const jobs = new Map();

  /** The columns with a number type sort as numbers. */
  const compare = (a, b) => {
    if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
    const x = Number(a), y = Number(b);
    if (typeof a !== "boolean" && a !== "" && b !== "" && Number.isFinite(x) && Number.isFinite(y)) return x - y;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
  };
  const view = (set) => set.view ?? set.rows;

  async function work(job, { tab, connection, database, sql, dialect, autoCommit, maxRows }) {
    const s = await sessions.editor(tab, connection, database);
    job.session = s;
    if (job.cancelled) throw fail("The query was cancelled.", "CANCELLED");
    await sessions.use(s, async (session) => {
      try {
        if (!autoCommit && !(await session.transaction())) await session.run(dialect.tx.begin);
        const parts = split(sql, dialect);
        for (const [n, part] of parts.entries()) {
          for (let i = 0; i < part.count; i++) {
            job.step = { at: n + 1, of: parts.length };
            const started = Date.now();
            const take = (r) => {
              for (const set of r.sets) job.sets.push({ ...set, sql: part.text, ms: Date.now() - started });
              job.messages.push(...r.messages);
              for (const count of r.affected) job.messages.push({ text: `${count} row${count === 1 ? "" : "s"} affected`, level: "count" });
            };
            // Only one plain read can stop at the limit: to stop a script would leave out its next statements.
            const single = !writes(part.text, dialect) && split(part.text, { ...dialect, batch: ";" }).length === 1;
            try { take(await session.run(part.text, { maxRows, stopAtMax: single })); } catch (e) {
              if (e.partial) take(e.partial);
              throw Object.assign(e, { offset: part.start, part: part.text });
            }
            if (job.cancelled) throw fail("The query was cancelled.", "CANCELLED");
          }
        }
      } finally { s.tx = await Promise.resolve(session.transaction()).catch(() => false); }
    });
  }

  return {
    /** Starts a job. Throws CONFIRM when the text has dangerous statements and `confirmed` is not true. */
    start({ tab, connection, database = null, sql, at = null, autoCommit = true, maxRows = 10_000, confirmed = false }) {
      const c = store.connection(connection), driver = sessions.driverOf(c), dialect = driver.dialect;
      let base = 0;
      if (at !== null) {
        const part = statementAt(sql, at, dialect);
        if (!part) throw fail("There is no statement at the cursor.");
        base = part.start;
        sql = part.text;
      }
      if (!split(sql, dialect).length) throw fail("There is no SQL to run.");
      if (c.readOnly && writes(sql, dialect)) throw fail("The connection is read-only. Change that in the connection to run this statement.", "READ_ONLY");
      const found = dangers(sql, dialect);
      if (found.length && !confirmed) throw fail("Confirm the dangerous statements.", "CONFIRM", { dangers: found, environment: c.environment });
      if ([...jobs.values()].some((j) => j.tab === tab && j.state === "running")) throw fail("The editor runs a query now.", "BUSY");
      for (const [id, j] of jobs) if (j.tab === tab) jobs.delete(id);
      const job = { id: crypto.randomUUID(), tab, state: "running", started: Date.now(), ended: null, sets: [], messages: [], error: null, step: null, session: null, cancelled: false, seen: Date.now() };
      jobs.set(job.id, job);
      job.done = work(job, { tab, connection, database, sql, dialect, autoCommit, maxRows }).then(() => { job.state = "done"; }, (e) => {
        job.state = e.code === "CANCELLED" ? "cancelled" : "error";
        // Where the error is in the text of the editor, when the server says it.
        let offset = null;
        if (e.position) offset = base + (e.offset ?? 0) + e.position - 1;
        else if (e.line) { offset = base + (e.offset ?? 0); for (let l = 1; l < e.line; l++) offset = Math.max(offset, base + sql.indexOf("\n", offset - base) + 1); }
        job.error = { message: e.message, code: e.code ?? "ERROR", number: e.number ?? null, line: e.line ?? null, offset, driver: e.driver };
      }).finally(() => {
        job.ended = Date.now();
        store.addHistory({ at: job.started, connection, name: c.name, database, sql, ms: job.ended - job.started, state: job.state, rows: job.sets.reduce((n, x) => n + x.rows.length, 0) });
      });
      return { job: job.id };
    },
    async cancel(id) {
      const j = jobs.get(id);
      if (!j || j.state !== "running") return;
      j.cancelled = true;
      if (j.session) await j.session.session.cancel();
    },
    /** The state of a job. Waits up to `wait` ms for its end. */
    async poll({ job, wait = 0 }) {
      const j = jobs.get(job);
      if (!j) throw fail("The result is gone. Run the query again.", "NO_JOB");
      j.seen = Date.now();
      if (j.state === "running" && wait) { let t; await Promise.race([j.done, new Promise((r) => { t = setTimeout(r, Math.min(wait, 1500)); })]); clearTimeout(t); }
      return { state: j.state, ms: (j.ended ?? Date.now()) - j.started, step: j.step, error: j.error, messages: j.messages.slice(-200), tx: Boolean(j.session?.tx),
        sets: j.state === "running" ? [] : j.sets.map((x) => ({ columns: x.columns, count: view(x).length, total: x.rows.length, truncated: x.truncated, sql: x.sql.slice(0, 200), ms: x.ms, order: x.order ?? null, filters: x.filters ?? [] })) };
    },
    set(job, set) {
      const x = jobs.get(job)?.sets[set];
      if (!x) throw fail("The result is gone. Run the query again.", "NO_JOB");
      return x;
    },
    page({ job, set = 0, offset = 0, limit = 500 }) {
      return { rows: view(this.set(job, set)).slice(offset, offset + Math.min(limit, 1000)).map((r) => r.map(short)) };
    },
    cell({ job, set = 0, row, column }) { return { value: view(this.set(job, set))[row]?.[column] ?? null }; },
    /** Sorts and filters the rows that were read. order: { column, desc }; filters: [{ column, op, value }]. */
    arrange({ job, set = 0, order = null, filters = [] }) {
      const x = this.set(job, set);
      x.order = order;
      x.filters = filters;
      const text = (v) => (v === null ? null : String(v).toLowerCase());
      const keep = (row) => filters.every(({ column, op, value }) => {
        const v = row[column];
        if (op === "null") return v === null;
        if (op === "not-null") return v !== null;
        if (op === "eq") return v !== null && String(v) === String(value);
        if (op === "ne") return v === null || String(v) !== String(value);
        if (op === "contains") return v !== null && text(v).includes(text(value));
        return true;
      });
      let rows = filters.length ? x.rows.filter(keep) : x.rows;
      if (order) rows = [...rows].sort((a, b) => compare(a[order.column], b[order.column]) * (order.desc ? -1 : 1));
      x.view = rows;
      return { count: rows.length };
    },
    rows: (job, set) => { const x = jobs.get(job)?.sets[set]; if (!x) throw fail("The result is gone. Run the query again.", "NO_JOB"); return { columns: x.columns, rows: view(x) }; },
    running: () => [...jobs.values()].some((j) => j.state === "running"),
    ofTab: (tab) => [...jobs.values()].find((j) => j.tab === tab)?.id ?? null,
    drop: (tab) => { for (const [id, j] of jobs) if (j.tab === tab) jobs.delete(id); },
    sweep(now = Date.now()) { for (const [id, j] of jobs) if (j.state !== "running" && now - j.seen > KEEP_MS) jobs.delete(id); },
  };
}
