// Long work that is not a query of an editor: package installs, backups, restores, imports and the SQL of an agent.

import crypto from "node:crypto";

export function createTasks() {
  const tasks = new Map();
  return {
    /** Starts `fn(ctx)`. ctx.progress(text) shows a step; ctx.onCancel(fn) sets what a cancel does. */
    start(kind, title, fn) {
      const t = { id: crypto.randomUUID(), kind, title, state: "running", text: "", result: null, error: null, started: Date.now(), ended: null, stop: null };
      tasks.set(t.id, t);
      const ctx = { progress: (text) => { t.text = text; }, onCancel: (f) => { t.stop = f; }, get cancelled() { return t.state === "cancelled"; } };
      Promise.resolve().then(() => fn(ctx)).then((r) => { if (t.state === "running") Object.assign(t, { state: "done", result: r ?? null }); },
        (e) => { if (t.state === "running") Object.assign(t, { state: "error", error: { message: e.message, code: e.code ?? "ERROR" } }); })
        .finally(() => { t.ended = Date.now(); });
      return { task: t.id };
    },
    get(id) { const t = tasks.get(id); if (!t) return { state: "error", error: { message: "The task is gone.", code: "NO_TASK" } }; const { stop: _stop, ...view } = t; return view; },
    cancel(id) { const t = tasks.get(id); if (t?.state === "running") { t.state = "cancelled"; t.stop?.(); } },
    running: () => [...tasks.values()].some((t) => t.state === "running"),
    sweep(now = Date.now()) { for (const [id, t] of tasks) if (t.ended && now - t.ended > 600_000) tasks.delete(id); },
  };
}
