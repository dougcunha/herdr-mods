// The helper of the Database mod: 1 Node process for each computer that holds the drivers and the sessions.
// HTTP on 127.0.0.1 with a random port and a random token, as the helper of PowerMods Core.
//
// Usage: node server.mjs <data folder> [pid of Herdr]
//
// It ends 1 minute after Herdr is gone (PowerDock is a second Herdr: when that one started the helper and closes,
// the requests of the main window keep it alive), or after 10 minutes with no request and no work. An open transaction then rolls back.

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "./api.mjs";

const VERSION = 1, MAX_BODY = 32 * 1024 * 1024, IDLE_MS = Number(process.env.DB_CLIENT_EXIT_MS) || 10 * 60_000, GONE_MS = Number(process.env.DB_CLIENT_GONE_MS) || 60_000;
const dir = process.argv[2], owner = Number(process.argv[3]) || 0;
if (!dir) { process.stderr.write("Usage: node server.mjs <data folder> [pid]\n"); process.exit(2); }
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
process.chdir(dir);

const here = path.dirname(fileURLToPath(import.meta.url)), found = path.join(dir, "helper.json"), lock = path.join(dir, "helper.lock"), logFile = path.join(dir, "helper.log");
const token = crypto.randomBytes(32).toString("hex"), instance = crypto.randomBytes(8).toString("hex");

/** Errors of the helper only: never SQL, values or passwords. */
function log(text) {
  try {
    if ((fs.statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > 256 * 1024) fs.rmSync(logFile);
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`, { mode: 0o600 });
  } catch { /* The log is not important enough to stop. */ }
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** The date of the newest source file: the mod starts a new helper after an update. */
const stamp = () => Math.max(...["", "drivers"].flatMap((d) => fs.readdirSync(path.join(here, d)).filter((f) => f.endsWith(".mjs")).map((f) => fs.statSync(path.join(here, d, f)).mtimeMs)), fs.statSync(path.join(here, "../sql-text.js")).mtimeMs);
const built = stamp();

function ask(info, route) {
  return new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port: info.port, path: route, method: "POST", headers: { "x-db-token": info.token, "content-type": "application/json" }, timeout: 1500 }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (d) => (text += d)).on("end", () => { try { resolve(JSON.parse(text)); } catch { resolve(null); } });
    });
    req.on("error", () => resolve(null)).on("timeout", () => req.destroy());
    req.end("{}");
  });
}

// Only 1 helper starts at a time. A lock whose process is gone, or older than 20 s, is stale.
for (let i = 0; ; i++) {
  try { fs.writeFileSync(lock, String(process.pid), { flag: "wx" }); break; } catch {
    const pid = Number(fs.readFileSync(lock, { encoding: "utf8", flag: "a+" })), age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (age > 20_000 || (pid && !alive(pid))) { fs.rmSync(lock, { force: true }); continue; }
    if (i > 40) process.exit(0);
    await new Promise((r) => setTimeout(r, 150));
  }
}
const unlock = () => fs.rmSync(lock, { force: true });
try {
  const other = JSON.parse(fs.readFileSync(found, "utf8")), health = await ask(other, "/health");
  if (health?.ok && !health.stale) { unlock(); process.exit(0); }
  // An old version with no work ends now. With work, it keeps its sessions, and this one waits for the next start.
  if (health?.ok) {
    if (health.busy || health.pending) { unlock(); process.exit(0); }
    await ask(other, "/exit");
  }
} catch { /* No helper runs. */ }

const { api, sweep, busy, pending, close } = await createApi(dir);
let last = Date.now(), ending = false;
async function end(reason, code = 0) {
  if (ending) return;
  ending = true;
  log(`end: ${reason}`);
  try { if (JSON.parse(fs.readFileSync(found, "utf8")).instance === instance) fs.rmSync(found); } catch { /* An other helper owns the file. */ }
  await Promise.race([close(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
  process.exit(code);
}

const same = (a) => { const x = Buffer.from(String(a ?? "")), y = Buffer.from(token); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (d) => { size += d.length; if (size > MAX_BODY) { reject(new Error("The request is too large.")); req.destroy(); } else parts.push(d); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}")); } catch { reject(new Error("The request is not valid JSON.")); } });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const send = (status, body) => { const text = JSON.stringify(body); res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(text); };
  try {
    // A web page cannot use the helper: it sends an Origin header, or an other host name.
    if (req.headers.origin !== undefined || req.headers.host !== `127.0.0.1:${server.address().port}`) return send(403, { ok: false });
    if (!same(req.headers["x-db-token"]) || req.method !== "POST") return send(401, { ok: false });
    if (req.url === "/health") return send(200, { ok: true, version: VERSION, instance, pid: process.pid, stale: stamp() !== built, busy: busy(), pending: pending() });
    if (req.url === "/exit") { send(200, { ok: true }); return void end("a new version starts"); }
    if (req.url !== "/rpc") return send(404, { ok: false });
    last = Date.now();
    const { method, params } = await readBody(req);
    if (!Object.hasOwn(api, method)) return send(200, { ok: false, error: { code: "NO_METHOD", message: `Unknown method ${method}.` } });
    try { send(200, { ok: true, result: (await api[method](params ?? {})) ?? null }); } catch (e) {
      const { code = "ERROR", dangers, environment, driver } = e;
      if (!(e.code && /^[A-Z_]+$/.test(e.code))) log(`${method}: ${String(e.stack).split("\n").slice(1, 3).join(" ")}`);
      send(200, { ok: false, error: { code, message: e.message, dangers, environment, driver } });
    }
  } catch (e) { if (!res.headersSent) send(400, { ok: false, error: { code: "ERROR", message: e.message } }); }
});
server.requestTimeout = 0;
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const tmp = `${found}.${process.pid}.tmp`;
fs.writeFileSync(tmp, JSON.stringify({ port: server.address().port, token, pid: process.pid, instance, version: VERSION }), { mode: 0o600 });
fs.renameSync(tmp, found);
unlock();
log(`start: pid ${process.pid}`);

setInterval(() => {
  if (owner && !alive(owner) && Date.now() - last > GONE_MS) return void end("Herdr is gone");
  sweep().catch((e) => log(`sweep: ${e.message}`));
  if (!busy() && Date.now() - last > IDLE_MS) end("no use");
}, Math.min(5000, IDLE_MS / 4));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => end(s));
// A driver can fail outside of a call (a socket that closes). The other sessions must go on.
process.on("uncaughtException", (e) => log(`error: ${e.message}`));
process.on("unhandledRejection", (e) => log(`error: ${e?.message}`));
