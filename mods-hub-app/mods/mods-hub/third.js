// The third-party mods that SETUP-PROMPT.md installs. This file has no imports:
// the mods-hub mod (in Herdr) and tools/record-third-party.mjs (in Node) both
// read it.
//
// repo: "owner/name" on GitHub. path: the mod folder in that repository; the
// update check asks GitHub for the last commit that changed this folder.
// ignore: files that the setup writes for this machine; they are not compared.
// description, icon (a file of icons/): what the Mods tab shows; a third-party mod has no kit.json.
// partOf: the mod that this mod is a part of. It goes on and off with it, and an uninstall takes both.

export const THIRD_PARTY = {
  "markdown-reader": { repo: "kissmikijr/herdr-markdown-reader", path: "mods/markdown-reader", icon: "book",
    description: "Opens Markdown files in a reader with a file tree, search and a project view." },
  "markdown-reader-pane": { repo: "kissmikijr/herdr-markdown-reader", path: "mods/markdown-reader-pane", icon: "columns", partOf: "markdown-reader",
    description: "The shortcut that opens Markdown Reader beside the current pane." },
  insights: { repo: "GaganSD/coding-agent-toolkit", path: "herdr-insights/mods/insights", home: "herdr-insights", ignore: ["runtime.json"],
    description: "A dashboard of your agent sessions: time, tokens and activity. It uses Node." },
};

/** The page of a third-party mod: its repository, or its folder for a mod inside a larger repository. */
export function thirdUrl(name) {
  const m = THIRD_PARTY[name];
  if (!m) return "";
  return m.home ? `https://github.com/${m.repo}/tree/main/${m.home}` : `https://github.com/${m.repo}`;
}

/** True for a file of mod `name` that is not compared (see `ignore`). */
export function thirdIgnored(name, path) {
  return (THIRD_PARTY[name]?.ignore ?? []).includes(String(path));
}
