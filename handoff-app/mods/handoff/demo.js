// Example data for the preview image: `herdr-app do handoff.demo` while the dialog is open.

const HOUR = 3600000;

export const DEMO = () => {
  const now = Date.now();
  return {
    error: "", busy: null, over: null, hasKey: true, doc: "demo", machine: null, place: "folder",
    source: { agent: "claude", id: "demo-session", machine: null },
    info: { tokens: 13400, messages: 212, meta: { agent: "claude", id: "demo-session", title: "Add a size limit to the export", cwd: "D:/MyProjects/herdr-mods", branch: "feat/export-limit", contextTokens: 164000, updatedAt: now - 2 * HOUR } },
    items: [{ id: "demo", file: "", agent: "claude", session: "demo-session", title: "Add a size limit to the export", mode: "jev", tokens: 31200, createdAt: now - HOUR, sourceUpdatedAt: now - 2 * HOUR, saved: true }],
  };
};
