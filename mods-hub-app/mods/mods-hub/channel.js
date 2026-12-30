// Pure helpers for update channels (main / beta). No herdr imports so Node tests can run them.

import { compareVersions, isBetaVersion } from "./version.js";

export const DEFAULT_CHANNEL = "main";
export const CHANNELS = ["main", "beta"];
export const REPO = "https://github.com/dougcunha/herdr-mods";

/** Returns "beta" only when explicitly selected; everything else falls back to "main". */
export function normalizeChannel(value) {
  return value === "beta" ? "beta" : DEFAULT_CHANNEL;
}

/** Raw GitHub base URL for the given channel branch. */
export function rawBase(ch = DEFAULT_CHANNEL) {
  return `https://raw.githubusercontent.com/dougcunha/herdr-mods/${normalizeChannel(ch)}`;
}

/** URL of SETUP-PROMPT.md on the given channel branch. */
export function sourceUrl(ch = DEFAULT_CHANNEL) {
  return `${rawBase(ch)}/SETUP-PROMPT.md`;
}

/** URL of the release notes for version `n` (`whats-new/<n>.md`) on the given channel branch. */
export function notesUrl(n, ch = DEFAULT_CHANNEL) {
  return `${rawBase(ch)}/whats-new/${n}.md`;
}

/** URL of the list of the versions that have notes, on the given channel branch. */
export function notesIndexUrl(ch = DEFAULT_CHANNEL) {
  return `${rawBase(ch)}/whats-new/index.json`;
}

/** URL of the README of an app folder on the given channel branch. */
export function readmeUrl(app, ch = DEFAULT_CHANNEL) {
  return `${rawBase(ch)}/${app}/README.md`;
}

/** Rewrites kit repository GitHub `/tree/main` URLs to match the active channel branch. */
export function repoUrlForChannel(url, ch = DEFAULT_CHANNEL) {
  if (typeof url !== "string") return url;
  const branch = normalizeChannel(ch);
  if (branch === DEFAULT_CHANNEL) return url;
  const prefix = `${REPO}/tree/main`;
  if (url === prefix) return `${REPO}/tree/${branch}`;
  if (url.startsWith(`${prefix}/`)) return `${REPO}/tree/${branch}/${url.slice(prefix.length + 1)}`;
  return url;
}

/**
 * True when shared state `s` was fetched for channel `ch`. Missing `s.channel` counts as "main".
 * A `remote` that is a number comes from a mods-hub before 1.0.0: it does not match, so the mod checks GitHub again.
 */
export function stateMatchesChannel(s, ch = DEFAULT_CHANNEL) {
  return typeof s?.remote !== "number" && normalizeChannel(s?.channel) === normalizeChannel(ch);
}

/** True when GitHub has a newer unskipped version on the active channel `ch`. */
export function isUpdateAvailable(s, local, ch = DEFAULT_CHANNEL) {
  return Boolean(stateMatchesChannel(s, ch) && s?.remote != null && compareVersions(s.remote, local) > 0 && s.remote !== s.skipped);
}

/** True when this machine has a beta that is ahead of the stable channel: the person can go back to `remote`. */
export function canReturnToStable(remote, local, ch = DEFAULT_CHANNEL) {
  return normalizeChannel(ch) === DEFAULT_CHANNEL && remote != null && isBetaVersion(local) && compareVersions(remote, local) < 0;
}

/** Builds the 1-line task prompt sent to the chosen agent for an update run. `from`: the beta that the person leaves. */
export function buildUpdateTask({ path, version, repo = REPO, channel = DEFAULT_CHANNEL, third = null, from = null }) {
  const ch = normalizeChannel(channel);
  if (third) {
    return `Read the file ${path}. It is the prompt of SETUP-PROMPT.md, version ${version}, from ${repo} (branch "${ch}"). Do only its section "Update a third-party mod", for the mod "${third}".`;
  }
  if (ch !== DEFAULT_CHANNEL) {
    return `Read the file ${path} and follow the instructions in it. It is the prompt of SETUP-PROMPT.md, version ${version}, from ${repo} (branch "${ch}" — clone this branch with \`git clone -b ${ch}\`).`;
  }
  const back = from ? ` I go back from the beta version ${from} to the stable version ${version}: follow its section "Return to the stable version".` : "";
  return `Read the file ${path} and follow the instructions in it. It is the prompt of SETUP-PROMPT.md, version ${version}, from ${repo} (branch "main").${back}`;
}
