// The helper as a process: the token, 1 helper at a time, plugins, and the end when Herdr is gone.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const SERVER = path.resolve(import.meta.dirname, "../mods/db-client/helper/server.mjs"), EXAMPLE = path.resolve(import.meta.dirname, "../examples/memory");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const start = (dir, env = {}, owner = process.pid) => spawn(process.execPath, [SERVER, dir, String(owner)], { env: { ...process.env, ...env }, stdio: "ignore", windowsHide: true });
const ended = (p) => (p.exitCode !== null ? Promise.resolve() : new Promise((r) => p.once("exit", r)));
async function info(dir, not = null) {
  for (let i = 0; i < 100; i++) { try { const x = JSON.parse(fs.readFileSync(path.join(dir, "helper.json"), "utf8")); if (x.instance !== not) return x; } catch { /* not yet */ } await sleep(50); }
  throw new Error("no helper");
}
function post(i, route, body = {}, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: i.port, path: route, method: "POST", headers: { "x-db-token": i.token, ...headers } }, (res) => { let t = ""; res.on("data", (d) => (t += d)).on("end", () => resolve({ status: res.statusCode, body: JSON.parse(t) })); });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-db-srv-")); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };

test("access, 1 helper at a time, and plugins", { timeout: 40_000 }, async (t) => {
  const dir = tmp(t), a = start(dir), i = await info(dir), rpc = async (method, params) => { const r = (await post(i, "/rpc", { method, params })).body; if (!r.ok) throw Object.assign(new Error(r.error.message), r.error); return r.result; };
  try {
    assert.equal((await post(i, "/rpc", {}, { "x-db-token": "no" })).status, 401);
    assert.equal((await post(i, "/rpc", {}, { origin: "http://evil" })).status, 403);
    assert.equal((await post(i, "/rpc", {}, { host: "evil" })).status, 403);
    assert.equal((await post(i, "/health")).body.stale, false);
    await assert.rejects(rpc("constructor", {}), (e) => e.code === "NO_METHOD");
    await ended(start(dir));
    assert.equal((await info(dir)).instance, i.instance);

    const seen = await rpc("plugins.inspect", { source: EXAMPLE });
    assert.deepEqual([seen.id, seen.installed], ["memory", false]);
    await rpc("plugins.install", { token: seen.token });
    assert.equal((await rpc("plugins.list")).find((p) => p.id === "memory").enabled, false);
    assert.ok(!(await rpc("drivers.list")).some((d) => d.id === "memory"));
    assert.deepEqual(await rpc("plugins.enable", { id: "memory", enabled: true }), { problem: null });
    const c = await rpc("conn.save", { connection: { name: "M", driver: "memory", values: {} } });
    assert.deepEqual((await rpc("tree.databases", { connection: c.id })).map((d) => d.name), ["memory"]);
    const { job } = await rpc("run.start", { tab: "x", connection: c.id, sql: "create table t(a int primary key); insert into t values (1); select * from t" });
    assert.equal((await rpc("run.poll", { job, wait: 1500 })).sets[0].count, 1);
    await rpc("plugins.enable", { id: "memory", enabled: false });
    await assert.rejects(rpc("tree.objects", { connection: c.id }), (e) => e.code === "NO_DRIVER");
    await rpc("plugins.enable", { id: "sqlite", enabled: false });
    assert.ok(!(await rpc("drivers.list")).some((d) => d.id === "sqlite"));
    await rpc("plugins.remove", { id: "memory" });
    assert.ok(!fs.existsSync(path.join(dir, "plugins/memory")));
    await assert.rejects(rpc("plugins.remove", { id: "postgres" }));
    const bad = path.join(dir, "bad");
    fs.mkdirSync(bad); fs.writeFileSync(path.join(bad, "driver.mjs"), ""); fs.writeFileSync(path.join(bad, "plugin.json"), JSON.stringify({ id: "bad", name: "B", contract: 1, packages: { x: "https://evil/x.tgz" } }));
    await assert.rejects(rpc("plugins.inspect", { source: bad }), /needs a version/);
  } finally { a.kill(); await ended(a); }
});
test("ends without use, and when Herdr is gone", { timeout: 20_000 }, async (t) => {
  const one = tmp(t), two = tmp(t), gone = spawn(process.execPath, ["-e", ""]);
  await ended(gone);
  const a = start(one, { DB_CLIENT_EXIT_MS: "400" }), b = start(two, { DB_CLIENT_EXIT_MS: "8000", DB_CLIENT_GONE_MS: "300" }, gone.pid);
  await Promise.all([ended(a), ended(b)]);
  assert.ok(!fs.existsSync(path.join(one, "helper.json")) && !fs.existsSync(path.join(two, "helper.json")));
});
