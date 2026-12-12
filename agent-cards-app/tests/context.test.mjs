import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  agentKind,
  machineOf,
  normalizePath,
  normalizeThresholds,
  severityOf,
  formatTokens,
  formatContextTooltip,
  inferMaxTokens,
  parseClaudeTail,
  parseCodexTail,
  parseAgyGenMetadataRows,
  sessionFromArgv,
  pickClaudeSession,
  pickCodexSession,
  pickAgySession,
  ContextTracker,
} from "../mods/agent-cards/context.js";

function varint(n) {
  const out = [];
  let v = n;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

function pbField(field, wire, payload) {
  const tag = varint(field * 8 + wire);
  if (wire === 0) return [...tag, ...varint(payload)];
  if (wire === 2) return [...tag, ...varint(payload.length), ...payload];
  throw new Error(`Unsupported wire ${wire}`);
}

function makeAgyF1Blob({ uncached, cached, model, modelLabel }) {
  const f4Body = [
    ...pbField(1, 0, 1532),
    ...pbField(2, 0, uncached),
    ...pbField(5, 0, cached),
  ];
  const f1Body = [
    ...pbField(3, 0, 1532),
    ...pbField(4, 2, f4Body),
    ...(model ? pbField(19, 2, [...Buffer.from(model, "utf8")]) : []),
    ...(modelLabel ? pbField(21, 2, [...Buffer.from(modelLabel, "utf8")]) : []),
  ];
  return Uint8Array.from(pbField(1, 2, f1Body));
}

function makeAgyF3SnapshotBlob() {
  const f3Body = [...pbField(1, 0, 1532), ...pbField(6, 0, 262144)];
  return Uint8Array.from(pbField(3, 2, f3Body));
}

test("agentKind and machineOf handle local and remote agents", () => {
  assert.equal(agentKind("claude-code"), "claude");
  assert.equal(agentKind("codex"), "codex");
  assert.equal(agentKind("antigravity"), "agy");
  assert.equal(agentKind("opencode"), null);
  assert.equal(machineOf("t159"), null);
  assert.equal(machineOf("ubuntu/t3"), "ubuntu");
});

test("parseClaudeTail sums input + cache_read + cache_creation, skips sidechains and truncated tail", () => {
  const lines = [
    JSON.stringify({
      type: "assistant",
      isSidechain: false,
      message: {
        model: "claude-sonnet-4-0",
        usage: { input_tokens: 10, cache_read_input_tokens: 80000, cache_creation_input_tokens: 4190 },
      },
    }),
    JSON.stringify({
      type: "assistant",
      isSidechain: true,
      message: {
        model: "claude-haiku-4-5",
        usage: { input_tokens: 500, cache_read_input_tokens: 1000 },
      },
    }),
    '{"type":"assistant","message":{"usage":{"input_tokens":',
  ].join("\n");

  const parsed = parseClaudeTail(lines);
  assert.ok(parsed);
  assert.equal(parsed.model, "claude-sonnet-4-0");
  assert.equal(parsed.usedTokens, 84200);
  assert.equal(parsed.maxTokens, 200_000);
  assert.equal(parsed.percentage, 42.1);
});

test("inferMaxTokens handles 200k, 1M families, [1m] suffix, and >200k auto-upgrade", () => {
  assert.equal(inferMaxTokens("claude", "claude-sonnet-4-0", 50_000), 200_000);
  assert.equal(inferMaxTokens("claude", "claude-sonnet-4-6", 50_000), 1_000_000);
  assert.equal(inferMaxTokens("claude", "claude-opus-4-6", 50_000), 1_000_000);
  assert.equal(inferMaxTokens("claude", "claude-opus-5-5", 50_000), 1_000_000);
  assert.equal(inferMaxTokens("claude", "claude-sonnet-4-0[1m]", 50_000), 1_000_000);
  assert.equal(inferMaxTokens("claude", "claude-sonnet-4-0", 240_000), 1_000_000);
  assert.equal(inferMaxTokens("agy", "gemini-4-neon", 120_000), 1_000_000);
  assert.equal(inferMaxTokens("codex", "gpt-6.2-sol", 18_687, 475_000), 475_000);
  assert.equal(inferMaxTokens("codex", "gpt-6.2-sol", 18_687, null), 200_000);
});

test("parseCodexTail reads last_token_usage.input_tokens (not total_token_usage), model_context_window and turn_context.model", () => {
  const lines = [
    JSON.stringify({ type: "turn_context", payload: { model: "gpt-6.2-sol", cwd: "/home/dougc" } }),
    JSON.stringify({
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { input_tokens: 999999, total_tokens: 999999 },
          last_token_usage: { input_tokens: 18687, cached_input_tokens: 14208 },
          model_context_window: 475000,
        },
      },
    }),
  ].join("\n");

  const parsed = parseCodexTail(lines);
  assert.ok(parsed);
  assert.equal(parsed.model, "gpt-6.2-sol");
  assert.equal(parsed.usedTokens, 18687);
  assert.equal(parsed.maxTokens, 475000);
  assert.equal(parsed.percentage, 3.9);

  const fallback = parseCodexTail(JSON.stringify({
    type: "event_msg",
    payload: { type: "token_count", info: { last_token_usage: { input_tokens: 50000 } } },
  }));
  assert.equal(fallback.model, "codex");
  assert.equal(fallback.maxTokens, 200_000);
  assert.equal(fallback.percentage, 25);
});

test("parseAgyGenMetadataRows skips trailing f3 snapshot and reads f1.f4 tokens + model", () => {
  const snap = makeAgyF3SnapshotBlob();
  const gen = makeAgyF1Blob({
    uncached: 5377,
    cached: 116957,
    model: "gemini-4-neon",
    modelLabel: "Gemini 4 Neon (High)",
  });
  const corrupt = Uint8Array.from([0xff, 0xff, 0xff]);
  const parsed = parseAgyGenMetadataRows([snap, corrupt, gen]);
  assert.ok(parsed);
  assert.equal(parsed.model, "gemini-4-neon");
  assert.equal(parsed.modelLabel, "Gemini 4 Neon (High)");
  assert.equal(parsed.usedTokens, 122334);
  assert.equal(parsed.maxTokens, 1_000_000);
  assert.equal(parsed.percentage, 12.2);
});

test("session matching prioritizes explicit labels/argv/PID and refuses ambiguous CWD matches", () => {
  const sid1 = "dad79568-3e2f-46f6-8875-2ee984d4b750";
  const sid2 = "21aecd40-841a-4f50-ba47-e25d8a417d76";

  const claudePick = pickClaudeSession(
    { pid: 100, cwd: "D:/projetos/app", created_ms: 10000, labels: { "resume.session": sid1 } },
    [{ pid: 200, sessionId: sid2, cwd: "D:\\Projetos\\app", startedAt: 11000 }],
  );
  assert.equal(claudePick?.sessionId, sid1);

  const claudeCaseInsensitive = pickClaudeSession(
    { pid: 100, cwd: "D:/projetos/app", created_ms: 10000, labels: {} },
    [{ pid: 200, sessionId: sid2, cwd: "D:\\Projetos\\app", startedAt: 11000 }],
  );
  assert.equal(claudeCaseInsensitive?.sessionId, sid2);

  assert.equal(
    sessionFromArgv("agy", {
      created_ms: 1000,
      argv: ["pwsh.exe", "-NoExit", "-Command", `& 'agy' '--conversation' '${sid1}'`],
    }, 5000),
    sid1,
  );

  // Ambiguous Codex panes sharing same CWD with no timestamps -> refused
  const codexAmbiguous = pickCodexSession(
    [
      { address: "t1", cwd: "/home/dougc/repo", createdMs: 0 },
      { address: "t2", cwd: "/home/dougc/repo", createdMs: 0 },
    ],
    [{ id: sid1, cwd: "/home/dougc/repo", startMs: 1000 }],
  );
  assert.equal(codexAmbiguous.size, 0);

  // Unambiguous single Agy pane in workspace URI
  const agyMatch = pickAgySession(
    [{ address: "t15d", cwd: "D:\\MyProjects\\herdr-mods", createdMs: 10000 }],
    [{ id: sid1, workspaces: ["file:///D:/MyProjects/herdr-mods"], updatedMs: 12000 }],
  );
  assert.equal(agyMatch.get("t15d")?.id, sid1);
  assert.equal(normalizePath("file:///D:/MyProjects/herdr-mods/"), "d:/myprojects/herdr-mods");
});

test("thresholds, severityOf (including inverted thresholds), formatting and remote filtering", async () => {
  assert.deepEqual(normalizeThresholds(undefined, null), { warn: 70, crit: 90 });
  assert.deepEqual(normalizeThresholds(60, 85), { warn: 60, crit: 85 });

  assert.equal(severityOf(59.9, 60, 85), "normal");
  assert.equal(severityOf(60, 60, 85), "warning");
  assert.equal(severityOf(85, 60, 85), "critical");
  // Inverted thresholds: critical must still win when pct >= crit
  assert.equal(severityOf(82, 90, 80), "critical");

  assert.equal(formatTokens(84200), "84.2k");
  assert.equal(formatTokens(200000), "200k");
  assert.equal(formatTokens(1000000), "1M");
  assert.equal(
    formatContextTooltip({
      agent: "claude",
      model: "claude-sonnet-4-6",
      modelLabel: "claude-sonnet-4-6",
      usedTokens: 84200,
      maxTokens: 200000,
      percentage: 42.1,
    }),
    "Context: 42.1% · 84.2k / 200k tokens · claude-sonnet-4-6",
  );

  // ContextTracker skips remote candidates and clears cached remote metrics when includeRemote is false
  const calls = [];
  const tracker = new ContextTracker({
    hc: async (args) => {
      calls.push({ kind: "hc", args });
      return { code: 0, stdout: JSON.stringify({ pid: 1, cwd: "/tmp", created_ms: 1000, labels: {} }) };
    },
    exec: async (_cmd, args, opts) => {
      calls.push({ kind: "exec", machine: opts?.on ?? null, payload: JSON.parse(args[2]) });
      return {
        code: 0,
        stdout: JSON.stringify({
          claude: {
            t1: {
              sessionId: "dad79568-3e2f-46f6-8875-2ee984d4b750",
              line: JSON.stringify({
                type: "assistant",
                message: { model: "claude-sonnet-4-0", usage: { input_tokens: 100000 } },
              }),
            },
          },
          codex: {
            "ubuntu/t3": {
              sessionId: "01a20581-88ab-7303-8e92-ac0742379990",
              lines: [JSON.stringify({
                type: "event_msg",
                payload: { type: "token_count", info: { last_token_usage: { input_tokens: 50000 }, model_context_window: 200000 } },
              })],
            },
          },
          agy: {},
          needsPythonAgy: [],
        }),
      };
    },
  });

  await tracker.refresh([
    { address: "t1", app: "claude-code", status: "working", turn: 1, cwd: "/tmp" },
    { address: "ubuntu/t3", app: "codex", status: "idle", turn: 2, cwd: "/home/dougc" },
  ], { includeRemote: true, now: 5000 });

  assert.equal(tracker.metrics.get("t1")?.percentage, 50);
  assert.equal(tracker.metrics.get("ubuntu/t3")?.percentage, 25);

  calls.length = 0;
  const changed = await tracker.refresh([
    { address: "t1", app: "claude-code", status: "working", turn: 1, cwd: "/tmp" },
    { address: "ubuntu/t3", app: "codex", status: "idle", turn: 2, cwd: "/home/dougc" },
  ], { includeRemote: false, now: 6000 });

  assert.equal(changed, true);
  assert.equal(tracker.metrics.has("ubuntu/t3"), false);
  assert.equal(calls.some((c) => c.machine === "ubuntu"), false);
});

// ---- Codex /clear: the real probe script against a CODEX_HOME fixture ----

function codexFixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agent-cards-codex-"));
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const dir = path.join(home, "sessions", String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate()));
  fs.mkdirSync(dir, { recursive: true });
  return { home, dir };
}

function codexMeta(id, cwd, startMs) {
  const ts = new Date(startMs).toISOString();
  return JSON.stringify({ timestamp: ts, type: "session_meta", payload: { id, session_id: id, timestamp: ts, cwd, originator: "codex-tui", thread_source: "user" } });
}

function codexTokens(used, max = 475000) {
  return JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: used }, model_context_window: max } } });
}

function writeSession(dir, id, lines, mtimeMs) {
  const fp = path.join(dir, `rollout-x-${id}.jsonl`);
  fs.writeFileSync(fp, lines.join("\n") + "\n");
  fs.utimesSync(fp, mtimeMs / 1000, mtimeMs / 1000);
  return fp;
}

function probeTracker(home, infos) {
  return new ContextTracker({
    hc: async (args) => ({ code: 0, stdout: JSON.stringify(infos[args[1]]) }),
    exec: async (cmd, args) => {
      assert.equal(cmd, "node");
      const stdout = execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, CODEX_HOME: home } });
      return { code: 0, stdout };
    },
  });
}

test("Codex /clear: the card follows the new session file and drops the old usage", async () => {
  const { home, dir } = codexFixture();
  const now = Date.now();
  const made = now - 3600_000;
  const OLD = "01a257d0-420d-7c01-ad0e-87d6ced9e1ac";
  const NEW = "01a2657c-4e03-7a00-b7a2-c70dea820421";
  const info = { pid: 2532, cwd: "/work", created_ms: made, labels: {},
    foreground: { argv: ["codex", "resume", "--last"], cwd: "/work", pid: 13253 } };
  const tracker = probeTracker(home, { "ubuntu/t3": info });
  const cand = [{ address: "ubuntu/t3", app: "codex", status: "idle", turn: 4, cwd: "/work" }];
  try {
    writeSession(dir, OLD, [codexMeta(OLD, "/work", made - 86400_000), codexTokens(410255)], now - 120_000);
    await tracker.refresh(cand, { now });
    assert.equal(tracker.metrics.get("ubuntu/t3")?.percentage, 86.4);

    // First message after /clear: Codex writes the new session file, no token count yet.
    const fp = writeSession(dir, NEW, [codexMeta(NEW, "/work", now - 60_000)], now - 10_000);
    const changed = await tracker.refresh(cand, { now: now + 1 });
    assert.equal(changed, true);
    assert.equal(tracker.metrics.has("ubuntu/t3"), false);

    // The reply comes: the card shows the usage of the new session.
    fs.appendFileSync(fp, codexTokens(69101) + "\n");
    await tracker.refresh(cand, { now: now + 2 });
    assert.equal(tracker.metrics.get("ubuntu/t3")?.percentage, 14.5);
    assert.equal(tracker.metrics.get("ubuntu/t3")?.sessionId, NEW);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Codex: two terminals in one folder keep their own sessions", async () => {
  const { home, dir } = codexFixture();
  const now = Date.now();
  const made = now - 3600_000;
  const A = "01a26657-0f0c-7c02-9608-b71014460860";
  const B = "01a26657-a272-7f12-ab7b-c88af27f23b7";
  const info = (pid) => ({ pid, cwd: "/work", created_ms: made, labels: {}, foreground: { argv: ["codex"], cwd: "/work", pid: pid + 1 } });
  const tracker = probeTracker(home, { t1: info(10), t2: info(20) });
  const cands = [
    { address: "t1", app: "codex", status: "idle", turn: 1, cwd: "/work" },
    { address: "t2", app: "codex", status: "idle", turn: 1, cwd: "/work" },
  ];
  try {
    writeSession(dir, A, [codexMeta(A, "/work", made + 1000), codexTokens(47500)], now - 60_000);
    writeSession(dir, B, [codexMeta(B, "/work", made + 2000), codexTokens(95000)], now - 1000);
    tracker.resolved.set("t1", A);
    tracker.resolved.set("t2", B);
    await tracker.refresh(cands, { now });
    assert.equal(tracker.metrics.get("t1")?.percentage, 10);
    assert.equal(tracker.metrics.get("t2")?.percentage, 20);
    assert.equal(tracker.headers.get(null).length, 2);
    cands[0].status = "working";
    writeSession(dir, A, [codexMeta(A, "/work", made + 1000), codexTokens(142500)], now + 1);
    writeSession(dir, B, [codexMeta(B, "/work", made + 2000), codexTokens(190000)], now + 2);
    await tracker.refresh(cands, { now: now + 3, workingOnly: true });
    assert.equal(tracker.metrics.get("t1")?.percentage, 30);
    assert.equal(tracker.metrics.get("t2")?.percentage, 20);
    await tracker.refresh(cands, { now: now + 4 });
    assert.equal(tracker.metrics.get("t2")?.percentage, 40);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
