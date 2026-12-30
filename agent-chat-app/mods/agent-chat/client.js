// The client of a local Node helper: finds it, starts it, and calls its functions (POST /rpc).
// Adapted from DB Client. Never replay a user action after an ambiguous network failure.

import { appHome, exec, readTextFile } from "herdr";

const home = () => String(appHome()).replace(/\\/g, "/").replace(/\/+$/, "");

// The helper must live longer than this exec. It gets the pid of Herdr (the parent of this program), to end with it.
const LAUNCH = [
  'const { spawn } = require("node:child_process"), [major, minor] = process.versions.node.split(".").map(Number);',
  'if (major < 22 || (major === 22 && minor < 16)) { process.stdout.write("OLD " + process.version); process.exit(0); }',
  'const p = spawn(process.execPath, ["--no-warnings", process.argv[1], process.argv[2], String(process.ppid)], { detached: true, stdio: "ignore", windowsHide: true });',
  'p.unref(); process.stdout.write("PID " + p.pid);',
].join("\n");

export class HelperError extends Error {
  constructor(e) { super(e?.message ?? "The helper gave no answer."); Object.assign(this, e, { code: e?.code ?? "HELPER" }); }
}

async function post(to, route, body = {}) {
  const res = await fetch(`http://127.0.0.1:${to.port}${route}`, { method: "POST", headers: { "x-chat-token": to.token, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("Helper unavailable.");
  return res.json();
}
const healthy = async (x) => { if (!x?.port) return null; try { const h = await post(x, "/health"); return h.ok ? h : null; } catch { return null; } };

/** data: the folder in data/ of the helper. server: its file, from the home of the Herdr app. */
export function createHelper({ data, server }) {
  const dataFolder = () => `${home()}/data/${data}`;
  let info = null, starting = null;
  const read = async () => { try { return JSON.parse(await readTextFile(`${dataFolder()}/helper.json`)); } catch { return null; } };

  async function start(cx) {
    const old = await read(), h = await healthy(old);
    if (h && h.protocol !== 2) throw new HelperError({ message: "An older Agent Chat helper is still running. Finish any active turns and restart Herdr." });
    if (h) return old;
    const r = await exec("node", ["-e", LAUNCH, `${home()}/${server}`, dataFolder()], { timeout: 10_000 }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
    if (r.stdout.startsWith("OLD ")) throw new HelperError({ code: "NO_NODE", message: `Node.js 22.16 or later is needed. This computer has ${r.stdout.slice(4)}.` });
    if (r.code !== 0) throw new HelperError({ code: "NO_NODE", message: `Node.js did not start: ${r.stderr.trim().slice(0, 200) || "it was not found"}.` });
    for (let i = 0; i < 60; i++) {
      await cx.sleep(100);
      const x = await read();
      // An old helper that still works on something goes on until its work ends.
      if (x?.protocol === 2 && (await healthy(x))?.protocol === 2) return x;
    }
    throw new HelperError({ message: `Could not start Agent Chat. Check Node.js and access to ${dataFolder()}.` });
  }

  /** Calls a function of the helper. Starts the helper when it does not run. */
  async function rpc(cx, method, params = {}) {
    for (let tries = 0; ; tries++) {
      // A terminal panel can outlive the idle helper and its port. Discover
      // and check the current instance before an action that cannot be replayed.
      let target = method === "sync" ? info : null;
      if (!target) {
        // A copy of the mod that closes stops its work: a start that never ends must not stop the others.
        if (!starting || Date.now() - starting.at > 15_000) {
          const mine = { at: Date.now() };
          mine.work = start(cx).finally(() => { if (starting === mine) starting = null; });
          starting = mine;
        }
        target = await starting.work;
        info = target;
      }
      let r;
      try { r = await post(target, "/rpc", { method, params }); } catch {
        if (info === target) info = null;
        if (method !== "sync") throw new HelperError({ message: "Agent Chat lost its connection. Check the conversation before trying again." });
        if (tries) throw new HelperError({ message: "Could not reconnect to Agent Chat." });
        continue;
      }
      if (r.ok) return r.result;
      throw new HelperError(r.error);
    }
  }

  return { rpc, dataFolder };
}
