// Example agents for the preview image: `herdr-app do agent-wall.demo` shows them, a second time hides them.
const claude = { name: "Claude Code", icon: "icons/claude.svg" }, codex = { name: "Codex", icon: "icons/codex.svg" };
const at = (minutes) => Date.now() - minutes * 60000;
const make = (address, status, space_name, title, branch, program, minutes, screen, more = {}) =>
  ({ address, status, space_name, title, branch, program, since: at(minutes), tab_name: "", demo: true, screen, ...more });

export const demoAgents = () => [
  make("demo1", "blocked", "api-server", "Add rate limits", "feat/rate-limits", claude, 2,
    `● One choice is left before I write the tests.\n\n${"─".repeat(80)}\n  Ask · Counters\n\n  Where should the counters live?\n\n  ❯ 1. Redis\n       Shared by all instances.\n    2. Memory\n       No new service, one counter for each instance.\n    3. Type something else\n\n  ↑/↓ to navigate · enter to select · esc to cancel`, { app: "claude-code" }),
  make("demo2", "blocked", "web-client", "Update dependencies", "chore/deps", codex, 6,
    "  Where should the new conversation run?\n\n› 1. Use current Git worktree  Keep using the current working directory\n  2. Create new Git worktree   Create a separate checkout of this repository in another directory\n\n  enter select · esc back", { app: "codex" }),
  make("demo3", "done", "docs-site", "Rewrite the install guide", "docs/install", claude, 1,
    "● The install guide now has one path for each system.\n\n  • Windows, macOS and Linux have their own section.\n  • The old screenshots are gone.\n  • Please check the screenshots on mobile.\n\n  Do you want me to open a pull request?",
    { actions: ["Please check the screenshots on mobile."], asks: [{ question: "Do you want me to open a pull request for the install guide?", options: ["Yes", "No"] }] }),
  make("demo4", "working", "api-server", "Fix the flaky login test", "fix/login-test", claude, 4,
    "● Running the login tests 20 times\n  ⎿  $ npm test -- login --repeat 20\n     PASS  login.test.ts (12.4 s)\n     PASS  login.test.ts (12.1 s)\n     PASS  login.test.ts (12.6 s)\n\n✶ Testing… (1m 12s · ↓ 3.1k tokens)",
    { colors: [12.4, 12.1, 12.6].map((time) => [["     PASS", 2], [`  login.test.ts (${time} s)`, null]]) }),
  make("demo5", "working", "mobile-app", "Dark mode for settings", "feat/dark-mode", codex, 9,
    "• I will move the colors of the settings screen to the theme file.\n    ▸ Edited src/theme.ts (+24 -3)\n    ▸ Edited src/Settings.tsx (+11 -19)\n\n• Working (48s • esc to interrupt)",
    { subs: [{ address: "demo5a", name: "reviewer", status: "working", depth: 0 }, { address: "demo5b", name: "screenshots", status: "idle", depth: 0 }] }),
  make("demo6", "waiting", "data-pipeline", "Load the March files", "main", claude, 12,
    "● The import runs in the background. I will check the row counts when it ends.\n  ⎿  Command running in background",
    { wait: { count: 1, items: [{ kind: "shell", description: "Import March" }] } }),
  make("demo7", "idle", "web-client", "Explain the router", "main", claude, 38, ""),
  make("demo8", "idle", "infra", "Rotate the staging keys", "main", codex, 95, ""),
];
