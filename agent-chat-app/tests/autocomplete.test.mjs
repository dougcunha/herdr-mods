import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter, listCatalog } from "../mods/agent-chat/helper/catalog.mjs";
import { activeToken, filterItems, applyCompletion, Autocomplete } from "../mods/agent-chat/autocomplete.js";

function write(path, content) {
  const dir = path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, content);
}

test("parseFrontmatter handles plain, quoted, folded and literal blocks", () => {
  assert.deepEqual(
    parseFrontmatter('---\nname: "demo"\ndescription: \'Quick demo\'\nargument-hint: "[file]"\n---\n# Body'),
    { name: "demo", description: "Quick demo", "argument-hint": "[file]" }
  );
  assert.deepEqual(
    parseFrontmatter("---\nname: folded\ndescription: >\n  First line\n  second line\n---\n"),
    { name: "folded", description: "First line second line" }
  );
  assert.deepEqual(
    parseFrontmatter("---\nname: lit\ndescription: |-\n  Line one\n  Line two\n---\n"),
    { name: "lit", description: "Line one Line two" }
  );
  assert.deepEqual(parseFrontmatter("# No frontmatter"), {});
});

test("listCatalog discovers skills, commands and plugins across all four agents with workspace precedence", t => {
  const root = mkdtempSync(join(tmpdir(), "chat-catalog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const cwd = join(root, "repo");
  const pluginDir = join(root, "plugins", "my-plugin");

  // Shared user + workspace override
  write(join(home, ".agents", "skills", "shared-skill", "SKILL.md"), "---\nname: shared-skill\ndescription: User version\n---\n");
  write(join(cwd, ".agents", "skills", "shared-skill", "SKILL.md"), "---\nname: shared-skill\ndescription: Workspace version\n---\n");
  write(join(home, ".agents", "skills", ".hidden", "SKILL.md"), "---\nname: hidden\ndescription: Should skip\n---\n");

  // Claude plugin + nested commands
  write(join(pluginDir, "skills", "plug-skill", "SKILL.md"), "---\nname: plug-skill\ndescription: From plugin\n---\n");
  write(join(pluginDir, "commands", "plug-cmd.md"), "---\ndescription: Plugin command\n---\n");
  write(join(home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({
    version: 2,
    plugins: {
      "my-plugin@local": [{ installPath: pluginDir, lastUpdated: "2026-01-01T00:00:00Z" }],
    },
  }));
  write(join(cwd, ".claude", "commands", "sub", "cmd.md"), "---\ndescription: Nested command\n---\n");
  write(join(cwd, ".claude", "commands", "README.md"), "# Not a command");

  const claude = listCatalog({ agent: "claude", cwd, home }).items;
  assert.equal(claude.find(i => i.name === "shared-skill")?.description, "Workspace version");
  assert.equal(claude.find(i => i.name === "shared-skill")?.trigger, "/");
  assert.equal(claude.find(i => i.name === "plug-skill")?.source, "plugin");
  assert.equal(claude.find(i => i.name === "plug-cmd")?.kind, "command");
  assert.equal(claude.find(i => i.name === "sub:cmd")?.trigger, "/");
  assert.equal(claude.find(i => i.name === "README"), undefined);
  assert.equal(claude.find(i => i.name === "hidden"), undefined);
  assert.equal(claude.find(i => i.name === "model")?.interactive, true);

  // AGY builtin + plugin + workflow
  write(join(home, ".gemini", "antigravity-cli", "builtin", "skills", "agy-b", "SKILL.md"), "---\nname: agy-b\ndescription: Builtin skill\n---\n");
  write(join(home, ".gemini", "config", "plugins", "p1", "antigravity", "skills", "p1-skill", "SKILL.md"), "---\nname: p1-skill\ndescription: AGY plugin\n---\n");
  write(join(home, ".gemini", "config", "plugins", "p2", "skills", "p2-skill", "SKILL.md"), "---\nname: p2-skill\ndescription: AGY plugin 2\n---\n");
  write(join(cwd, ".agent", "workflows", "ship.md"), "---\ndescription: Ship workflow\n---\n");

  const agy = listCatalog({ agent: "agy", cwd, home }).items;
  assert.equal(agy.find(i => i.name === "agy-b")?.source, "builtin");
  assert.equal(agy.find(i => i.name === "p1-skill")?.source, "plugin");
  assert.equal(agy.find(i => i.name === "p2-skill")?.source, "plugin");
  assert.equal(agy.find(i => i.name === "ship")?.kind, "command");
  assert.equal(agy.find(i => i.name === "grill-me")?.trigger, "/");

  // Codex $ skills + / builtins
  write(join(home, ".codex", "skills", "codex-only", "SKILL.md"), "---\nname: codex-only\ndescription: Codex user skill\n---\n");
  write(join(cwd, ".codex", "skills", "repo-codex", "SKILL.md"), "---\nname: repo-codex\ndescription: Codex repo skill\n---\n");

  const codex = listCatalog({ agent: "codex", cwd, home }).items;
  assert.equal(codex.find(i => i.name === "shared-skill")?.trigger, "$");
  assert.equal(codex.find(i => i.name === "shared-skill")?.description, "Workspace version");
  assert.equal(codex.find(i => i.name === "codex-only")?.trigger, "$");
  assert.equal(codex.find(i => i.name === "repo-codex")?.trigger, "$");
  assert.equal(codex.find(i => i.name === "compact")?.trigger, "/");

  // OpenCode skills + commands
  write(join(home, ".config", "opencode", "skills", "oc-skill", "SKILL.md"), "---\nname: oc-skill\ndescription: OC user skill\n---\n");
  write(join(cwd, ".opencode", "command", "deploy.md"), "---\ndescription: Deploy app\n---\n");

  const opencode = listCatalog({ agent: "opencode", cwd, home }).items;
  assert.equal(opencode.find(i => i.name === "oc-skill")?.trigger, "/");
  assert.equal(opencode.find(i => i.name === "deploy")?.kind, "command");
  assert.equal(opencode.find(i => i.name === "models")?.interactive, true);
  assert.deepEqual(listCatalog({ agent: "unknown", cwd, home }).items, []);
});

test("activeToken enforces trigger rules and ignores paths, URLs and mid-word symbols", () => {
  assert.deepEqual(activeToken("/pl", 3, "claude"), { trigger: "/", query: "pl", start: 0, end: 3 });
  assert.deepEqual(activeToken("Run /pl", 7, "agy"), { trigger: "/", query: "pl", start: 4, end: 7 });
  assert.deepEqual(activeToken("One\n/co", 7, "opencode"), { trigger: "/", query: "co", start: 4, end: 7 });
  assert.equal(activeToken("$skill", 6, "claude"), null);
  assert.deepEqual(activeToken("$sk", 3, "codex"), { trigger: "$", query: "sk", start: 0, end: 3 });
  assert.deepEqual(activeToken("Use $sk", 7, "codex"), { trigger: "$", query: "sk", start: 4, end: 7 });
  assert.deepEqual(activeToken("/co", 3, "codex"), { trigger: "/", query: "co", start: 0, end: 3 });
  assert.equal(activeToken("Check /co", 9, "codex"), null);

  // Non-triggers
  assert.equal(activeToken("https://example.com/a", 21, "claude"), null);
  assert.equal(activeToken("C:/Temp/a", 9, "claude"), null);
  assert.equal(activeToken("/tmp/foo", 8, "claude"), null);
  assert.equal(activeToken("foo$bar", 7, "codex"), null);
  assert.equal(activeToken("hi", 2, "unknown"), null);

  // UTF-16 surrogate pair (emoji) before trigger
  const withEmoji = "👋 $gr";
  assert.deepEqual(activeToken(withEmoji, withEmoji.length, "codex"), { trigger: "$", query: "gr", start: 3, end: 6 });
});

test("filterItems ranks matches and separates triggers", () => {
  const items = [
    { trigger: "/", name: "plan", description: "Planning mode", kind: "command" },
    { trigger: "/", name: "planner", description: "Helper", kind: "skill" },
    { trigger: "/", name: "explain-plan", description: "SQL plan", kind: "command" },
    { trigger: "/", name: "notes", description: "Includes plan word", kind: "skill" },
    { trigger: "$", name: "plan", description: "Codex skill", kind: "skill" },
  ];
  assert.deepEqual(filterItems(items, { trigger: "/", query: "plan" }).map(i => i.name), ["plan", "planner", "explain-plan", "notes"]);
  assert.deepEqual(filterItems(items, { trigger: "/", query: "" }).map(i => i.name), ["notes", "planner", "explain-plan", "plan"]);
  assert.deepEqual(filterItems(items, { trigger: "$", query: "plan" }).map(i => i.name), ["plan"]);
});

test("applyCompletion replaces token cleanly without double spaces", () => {
  const r1 = applyCompletion("Use $po now", { trigger: "$", query: "po", start: 4, end: 7 }, { trigger: "$", name: "ponytail" });
  assert.deepEqual(r1, { text: "Use $ponytail now", cursor: 13 });
  const r2 = applyCompletion("Use $po", { trigger: "$", query: "po", start: 4, end: 7 }, { trigger: "$", name: "ponytail" });
  assert.deepEqual(r2, { text: "Use $ponytail ", cursor: 14 });
});

test("Autocomplete manages selection, wrap-around, dismiss and accept lifecycle", () => {
  let value = "/p", cursor = 2;
  const input = {
    value: () => value,
    set_value: next => { value = next; },
    set_selected_range: range => { cursor = range.end; },
  };
  const ac = new Autocomplete();
  ac.setItems([
    { trigger: "/", name: "plan", description: "Plan", kind: "command" },
    { trigger: "/", name: "ponytail", description: "Lazy", kind: "skill" },
  ]);
  assert.equal(ac.sync(value, cursor, "claude"), true);
  assert.equal(ac.isOpen(), true);
  assert.equal(ac.current().name, "ponytail");
  ac.move(-1);
  assert.equal(ac.current().name, "plan");
  ac.move(1);
  assert.equal(ac.current().name, "ponytail");

  assert.equal(ac.dismiss(), true);
  assert.equal(ac.isOpen(), false);
  assert.equal(ac.sync("/p", 2, "claude"), false);
  assert.equal(ac.sync("/pl", 3, "claude"), true);
  assert.equal(ac.current().name, "plan");

  assert.equal(ac.accept(input), true);
  assert.equal(value, "/plan ");
  assert.equal(cursor, 6);
  assert.equal(ac.isOpen(), false);
});
