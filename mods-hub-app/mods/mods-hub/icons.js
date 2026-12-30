// The icons of the PowerMods dialog. They are in icons/, so they do not depend on another mod.

import { MOD } from "./setup.js";

/** The path of `icons/<name>.svg`. */
export const glyph = (name) => `mods/${MOD}/icons/${name}.svg`;

/** The icon of each kit mod. */
const KIT = {
  "agent-chat": "chat", "agent-cards": "bot", "agent-resume": "history", "agent-wall": "terminal", automations: "zap", "ci-dash": "ci", "daily-log": "calendar", "db-client": "database",
  "files-md": "files", "files-md-menu": "list", "git-client": "git", "git-dash": "repos", "github-clone": "github", handoff: "handoff",
  "image-viewer": "image", issues: "issue", kanban: "board", keybinds: "keyboard", "mods-hub": "grid", "power-dock": "dock",
  "powermods-core": "core", prs: "pr", "quick-actions": "actions", "repo-launcher": "repo", "repo-launcher-status": "repo", "session-hub": "sessions",
  "skill-bundles": "bundles", "space-deck": "layers", "spec-board": "specs", "pilot": "pilot", "tab-namer": "pencil", "tabs-dock": "panel",
  tokenhound: "gauge", "visual-review": "eye",
};

/** The icon of an origin: also the icon of a mod that has none of its own. */
export const ORIGIN_ICON = { kit: "package", third: "puzzle", manual: "user", herdr: "monitor" };

/**
 * The icon path of mod `name`: `own` (a file of icons/), else the kit table, else an SVG file of the mod with its name
 * or a common icon name, else the icon of its origin. `files`: the file names of the mod folder.
 */
export function modIcon(name, origin, files, own) {
  if (own ?? KIT[name]) return glyph(own ?? KIT[name]);
  const file = [`${name}.svg`, "icon.svg", "logo.svg"].find((f) => files.includes(f));
  return file ? `mods/${name}/${file}` : glyph(ORIGIN_ICON[origin] ?? "package");
}
