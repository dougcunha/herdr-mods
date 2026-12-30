import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { win32, posix } from "node:path";

const run = promisify(execFile);

export function destination(machines, name, previous) {
  const m = machines.find(x => x.name === name);
  if (!m || !m.id || m.state !== "connected") throw new Error("Reconnect " + name + " in Herdr before sending.");
  if (m.via || !m.target || /[\s\0]/.test(m.target) || m.target.startsWith("-")) {
    throw new Error("Agent Chat needs a direct SSH target for " + name + ".");
  }
  if (previous && (previous.id !== m.id || previous.target !== m.target)) {
    throw new Error("This machine has changed. Start a new chat to use the new destination.");
  }
  return { id: m.id, target: m.target };
}

export async function resolveHost(name, prior) {
  const { stdout } = await run("hc", ["machine", "ls"], { timeout: 8000, windowsHide: true });
  return destination(JSON.parse(stdout).machines, name, prior);
}

export const absoluteRemote = path => typeof path === "string" && !/[\0\r\n]/.test(path)
  && (posix.isAbsolute(path) || (win32.isAbsolute(path) && /^[a-z]:/i.test(path)));

// Sent as a constant command. Project paths, arguments and prompts travel on stdin.
// Keep the bootstrap compatible with both Windows and Unix SSH login shells.
function relay() {
  const fs = require('node:fs');
  const path = require('node:path');
  const bytes = Buffer.alloc(32768);
  let n = 0;
  while (n < bytes.length && fs.readSync(0, bytes, n, 1) === 1 && bytes[n] !== 10) n++;
  const { program, args, cwd } = JSON.parse(bytes.toString('utf8', 0, n));
  if (!path.isAbsolute(cwd) || !fs.statSync(cwd).isDirectory()) throw Error('Invalid remote directory');
  if (!['codex', 'claude', 'agy', 'opencode'].includes(program)) throw Error('Unsupported agent');
  delete process.env.CLAUDECODE;
  const home = require('node:os').homedir();
  const bins = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.opencode', 'bin'),
    path.join(home, '.cache', 'opencode', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, 'scoop', 'persist', 'bun', 'bin'),
    path.join(home, 'AppData', 'Local', 'Programs', 'OpenAI', 'Codex', 'bin'),
    path.join(home, 'AppData', 'Local', 'agy', 'bin'),
  ];
  process.env.PATH = [process.env.PATH, ...bins].join(path.delimiter);
  const child = require('node:child_process').spawn(program, args, { cwd, stdio: ['pipe','inherit','inherit'], windowsHide: true });
  child.on('error', e => { console.error(e.message); process.exit(1); });
  child.on('close', code => process.exit(code ?? 1));
  child.stdin.on('error', () => {});
  process.stdin.pipe(child.stdin);
  function stop() { child.kill(); setTimeout(() => child.kill('SIGKILL'), 1500).unref(); }
  process.stdin.on('end', stop);
  process.on('SIGHUP', stop);
  process.on('SIGTERM', stop);
}

export function remoteProcess(host, program, args, cwd) {
  const script = "(" + relay.toString().replace(/\r?\n/g, " ") + ")()";
  const child = spawn("ssh", ["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
    "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no", "--", host.target,
    'node -e "' + script + '"'], { windowsHide: true });
  child.stdin.write(JSON.stringify({ program, args, cwd }) + "\n");
  return child;
}
