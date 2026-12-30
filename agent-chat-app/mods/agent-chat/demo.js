export function sample() {
  const cwd = "D:/MyProjects/herdr-mods";
  const rows = [
    ["codex", "Keyboard navigation"],
    ["claude", "Review the new theme"],
    ["agy", "Search across sessions"],
  ].map(([agent, title], id) => ({ agent, title, cwd, machine: id === 1 ? "notebook" : null, id: String(id), state: "Ready" }));
  return { rows, chat: { ...rows[0], requests: [], items: [
    { kind: "user", text: "Add keyboard navigation to the session list. Keep the selected row visible." },
    { kind: "reply", text: "I’ll check how the list tracks focus and scroll position." },
    { kind: "tool", title: "Read   ·   sessions.js", text: "Session list", status: "completed" },
    { kind: "tool", title: "Changes   ·   2 files   +34  −6", text: "Updated navigation and tests", status: "completed" },
    { kind: "tool", title: "node --test tests/navigation.test.mjs", text: "12 tests passed", status: "completed" },
    { kind: "reply", text: "**Keyboard navigation is ready.** Use ↑ and ↓ to move between sessions and Enter to open one. The list scrolls only when the selected row leaves the viewport.\n\nAll 12 navigation tests passed." }
  ].map((v, i) => ({ ...v, id: String(i) })) } };
}
