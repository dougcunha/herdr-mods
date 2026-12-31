import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The mod imports "herdr", which exists only in the app: stubs take the place of the imports.
const load = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/^import .*$/gm, "");
const stubs = `const exec = async () => ({ code: 0 }), localHome = () => "", readTextFile = async () => "", fs = {};
const shared = () => null, setShared = () => {};
const appWindow = () => ({ platform: globalThis.testPlatform });
const mergeAgentArgs = (a, b) => [...a, ...b], globalAgentSettings = () => ({});\n`;
// The core without its own copies of these 2 helpers, which the stubs replace.
const core = load("../powermods-core-app/client/core.js")
  .replace(/^export function (mergeAgentArgs|globalAgentSettings)\b/gm, "function unused_$1");
const source = `${core}\n${load("../issues-app/mods/issues/agent-accounts.js")}`;
const { agentStart, buildAgentLaunch, quotedLaunch } = await import(`data:text/javascript,${encodeURIComponent(stubs + source)}`);

const claude = { key: "claude", run: ["claude"] };
const quoted = '/sdd-triar --jira APP-1\n"""\n"Status" -> "Done -> x" it\'s ’ \\"f\\" $env:PATH `n\n"""';

test("a prompt with quotes gets its own shell on Windows, and nothing else changes", async () => {
  globalThis.testPlatform = "windows";
  assert.deepEqual(await buildAgentLaunch(claude, [], "no quotes", null, null, ""), { argv: ["claude"], task: "no quotes" });
  const { argv, task } = await buildAgentLaunch(claude, ["-x"], quoted, null, null, "");
  assert.equal(argv[0], "powershell");
  assert.equal(task, undefined);
  assert.ok(argv.every((a) => !a.includes('"')));
  const account = { dir: "C:/Users/me/.claude-work" };
  const own = (await buildAgentLaunch(claude, [], quoted, account, null, "")).argv.at(-1);
  assert.ok(own.startsWith("$env:CLAUDE_CONFIG_DIR='C:\\Users\\me\\.claude-work'; & 'claude' "));
  globalThis.testPlatform = "macos";
  assert.deepEqual(await buildAgentLaunch(claude, [], quoted, null, null, ""), { argv: ["claude"], task: quoted });
});

test("agentStart keeps the quotes on this computer only when it is Windows", () => {
  globalThis.testPlatform = "windows";
  assert.equal(agentStart(["claude"], 'say "hi"').argv[0], "powershell");
  assert.equal(agentStart(["copilot"], 'say "hi"').argv[0], "powershell");
  assert.deepEqual(agentStart(["claude"], 'say "hi"', { on: "server" }), { argv: ["claude"], task: 'say "hi"' });
  assert.deepEqual(agentStart(["claude"], "no quotes"), { argv: ["claude"], task: "no quotes" });
  globalThis.testPlatform = "linux";
  assert.deepEqual(agentStart(["claude"], 'say "hi"'), { argv: ["claude"], task: 'say "hi"' });
});

// Like Herdr: <shell> -NoExit -Command "& 'prog' 'arg' …" (without -NoExit here).
test("the program gets the prompt unchanged from each PowerShell", { skip: process.platform !== "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-"));
  try {
    const script = join(dir, "args.js");
    writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)))");
    const quote = (s) => `'${s.replace(/['\u2018-\u201B]/g, "$&$&")}'`;
    const shells = ["powershell", "pwsh"].filter((s) => spawnSync(s, ["-NoProfile", "-Command", "1"]).status === 0);
    assert.ok(shells.length);
    const run = (shell, command) => new Promise((done) => {
      execFile(shell, ["-NoProfile", "-Command", command], { encoding: "utf8" }, (_e, stdout, stderr) => done({ stdout, stderr }));
    });
    const check = async (shell, prompt, want = prompt) => {
      const command = `& ${quotedLaunch([process.execPath, script, "--flag", prompt]).map(quote).join(" ")}`;
      const { stdout, stderr } = await run(shell, command);
      assert.deepEqual(JSON.parse(stdout || "[]"), ["--flag", want], `${shell}: ${stderr}`);
    };
    for (const shell of shells) await Promise.all([
      check(shell, quoted), check(shell, 'say "hi"'), check(shell, `${'"x" -> '.repeat(1500)}end`),
      // A prompt with each space between quotes gets 1 space in front.
      check(shell, '"a b"', ' "a b"'), check(shell, 'a" b', ' a" b'),
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
