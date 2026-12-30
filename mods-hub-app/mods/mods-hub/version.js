// The versions of the kit: `1.1.0` (stable), `1.0.1` (hotfix), `1.1.0-beta.3` (beta).
// Pure helpers without imports: the mod, tools/release.mjs and the Node tests use them.

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;
const VERSION_LINE = /<!--\s*herdr-mods-version:\s*(\S+)\s*-->/;

/** The most versions that the "What's new" tab shows. */
export const MAX_NOTES = 10;

/**
 * `[major, minor, patch, beta]`; `beta` is Infinity for a stable version. Null when `v` is not a version.
 * Before 1.0.0 the version was 1 number for both channels. 301 to 311 existed only on `beta`, so they count as a
 * beta of 1.1.0; every other number counts as older than 1.0.0.
 */
export function parseVersion(v) {
  const text = String(v ?? "").trim();
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return n >= 301 && n <= 311 ? [1, 1, 0, 0] : [0, n, 0, Infinity];
  }
  const m = text.match(SEMVER);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? Infinity : Number(m[4])] : null;
}

/** True for a version of the current format, not for an old number. */
export const isSemver = (v) => typeof v === "string" && SEMVER.test(v);

/** Negative when `a` is older than `b`, 0 when equal, positive when newer. A bad value is older than all versions. */
export function compareVersions(a, b) {
  const x = parseVersion(a) ?? [-1, 0, 0, 0], y = parseVersion(b) ?? [-1, 0, 0, 0];
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

export const isBetaVersion = (v) => Number.isFinite(parseVersion(v)?.[3] ?? Infinity);

/** The version in the `<!-- herdr-mods-version: … -->` line of SETUP-PROMPT.md. Null when it is missing or bad. */
export function readVersionLine(text) {
  const v = String(text ?? "").match(VERSION_LINE)?.[1];
  return isSemver(v) ? v : null;
}

/**
 * The versions that the "What's new" tab shows, newest first: the ones of `index` (whats-new/index.json) after `local`,
 * up to `remote`, at most MAX_NOTES. Only `remote` when this machine has it or is ahead.
 * A beta below a stable version of the list is left out: the notes of the stable version sum it up.
 */
export function noteVersions(local, remote, index = []) {
  if (!parseVersion(remote)) return [];
  if (compareVersions(local, remote) >= 0) return [remote];
  const list = [...new Set([...(Array.isArray(index) ? index : []).filter(isSemver), remote])]
    .filter((v) => compareVersions(v, local) > 0 && compareVersions(v, remote) <= 0)
    .sort((a, b) => compareVersions(b, a));
  const stable = list.find((v) => !isBetaVersion(v));
  return list.filter((v) => !isBetaVersion(v) || !stable || compareVersions(v, stable) > 0).slice(0, MAX_NOTES);
}
