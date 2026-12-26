// Example data for the preview image: `herdr-app do session-hub.demo` while the hub is on the screen.

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const DEMO = () => {
  const now = Date.now();
  const row = (id, agent, title, cwd, branch, context, age, more = {}) => ({
    key: id, machine: null, agent, id, account: "default", title, first: title, cwd: `D:/MyProjects/${cwd}`, branch, model: "", context, created: now - age - 2 * HOUR,
    updated: now - age, headless: false, deleted: false, favorite: false, name: null, tags: [], handoffs: 0, hit: null, ...more,
  });
  const rows = [
    row("a", "claude", "Add a size limit to the export", "herdr-mods", "feat/export-limit", 164000, 12 * MIN, { favorite: true, tags: ["export"], handoffs: 1, model: "claude-opus-5-6" }),
    row("b", "codex", "Find why the preview is empty", "TokenHound", "main", 88000, 3 * HOUR, { machine: "ubuntu", tags: ["bug"] }),
    row("c", "opencode", "Write the tests of the parser", "context-brake", "test/parser", 41000, 5 * HOUR),
    row("d", "agy", "Compare the 2 cache designs", "WorktreeSweep", "main", 120000, DAY + HOUR, { favorite: true }),
    row("e", "claude", "Review the setup prompt", "herdr-mods", "main", 97000, DAY + 4 * HOUR, { tags: ["docs"] }),
    row("f", "claude", "Rename the settings of the dock", "herdr-plugins", "main", 58000, 3 * DAY, { deleted: true, handoffs: 1 }),
    row("g", "codex", "Move the release notes to 1 folder", "agent-skills", "chore/notes", 23000, 4 * DAY),
  ];
  return {
    result: { rows, total: rows.length, agents: { claude: 3, codex: 2, opencode: 1, agy: 1 }, tags: { bug: 1, docs: 1, export: 1 }, machines: {} },
    selected: "a", from: 0, error: "", asking: null, handoffMod: true, problems: {}, reading: new Set(),
    texts: [
      { role: "user", text: "The export writes files of any size. Add a limit, and tell the person when a file is over it." },
      { role: "assistant", text: "The export has 1 writer, so the limit goes there:\n\n- `writer.js` stops at the limit and gives the number of rows that it wrote.\n- The dialog shows a warning with that number.\n\nI add a test for a file that is exactly at the limit." },
      { role: "user", text: "Good. Use 50 MB as the default, and make it a setting." },
      { role: "assistant", text: "Done. The setting is **Size limit of an export**, with 50 MB as the default. All 31 tests pass." },
    ],
  };
};
