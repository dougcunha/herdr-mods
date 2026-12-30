import { remoteProcess } from "./remote.mjs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// One ordered stdio channel per session. Only initialization and short RPCs time out.
// A prompt (and any approvals it waits for) can take as long as necessary.
export function connect(program, args, cwd, receive, exited, host) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const child = host ? remoteProcess(host, program, args, cwd) : spawn(program, args, { cwd, env, windowsHide: true, shell: false });
  const pending = new Map();
  let serial = 0, closed = false, diagnostic = "";
  child.stderr.setEncoding("utf8").on("data", s => { diagnostic = (diagnostic + s).slice(-1600); });
  function close(error = new Error("Session stopped.")) {
    if (closed) return;
    closed = true;
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
    child.stdin.destroy();
    if (child.exitCode == null && !child.signalCode) {
      child.kill();
      setTimeout(() => { if (child.exitCode == null && !child.signalCode) child.kill("SIGKILL"); }, 1500).unref();
    }
    exited(error);
  }
  child.on("error", close);
  child.stdin.on("error", close);
  child.on("close", code => close(new Error(program + " exited (" + code + "). " + diagnostic.trim())));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on("error", close);
  lines.on("line", line => {
    if (closed || !line.trim()) return;
    try {
      const msg = JSON.parse(line);
      const p = !msg.method && pending.get(msg.id);
      if (!p) return receive(msg);
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    } catch (e) { close(e); }
  });
  function send(msg) {
    if (closed) throw new Error("Agent disconnected.");
    child.stdin.write(JSON.stringify(msg) + "\n");
  }
  function call(method, params, timeout = 45000) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      send({ jsonrpc: "2.0", id, method, params });
      const timer = timeout ? setTimeout(() => close(new Error(method + " timed out.")), timeout) : null;
      pending.set(id, { resolve, reject, timer });
    });
  }
  return { send, call, close };
}
