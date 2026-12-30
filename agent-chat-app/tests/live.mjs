// Opt in explicitly. Each agent sends two short prompts using its local credentials.
import { Session } from "../mods/agent-chat/helper/session.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

async function check(agent) {
  const cwd = mkdtempSync(join(tmpdir(), "agent-chat-"));
  const d = { agent, cwd, items: [], requests: [], rev: 0 };
  for (const prompt of ["Reply only LIME42. Do not use tools.", "Repeat your previous answer exactly. No tools."]) {
    const s = new Session(d, () => {});
    const guard = setTimeout(() => s.disconnect("Timed out"), 60000);
    try {
      await s.send(prompt);
      while (s.active) await delay(100);
      assert.ok(d.remote);
      assert.equal(d.items.at(-1).kind, "reply", d.items.at(-1).text.slice(0, 250));
      assert.match(d.items.at(-1).text, /LIME42/i);
    } finally {
      clearTimeout(guard);
      s.disconnect();
    }
    await delay(800);
  }
  console.log(agent, "passed startup and resume");
}
await Promise.all(process.argv.slice(2).map(check));
