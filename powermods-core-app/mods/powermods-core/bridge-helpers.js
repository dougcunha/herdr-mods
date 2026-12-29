// Pure validation and branch-choice helpers for the PowerMods Core Worktree Bridge.
// Zero `herdr` imports so Node unit tests can exercise this module directly.

export const BRIDGE_REQ_TTL_MS = 60000;
export const BRIDGE_RES_MAX_AGE_MS = 5 * 60000;

const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MACHINE_RE = /^[A-Za-z0-9._-]{1,64}$/;
const ACTIONS = new Set(["create", "remove", "list"]);

/**
 * Validate a parsed bridge request JSON object.
 * Returns `{ ok: true, req }` or `{ ok: false, id, error }`.
 */
export function validateBridgeRequest(raw, nowMs = Date.now(), ttlMs = BRIDGE_REQ_TTL_MS) {
  const id = typeof raw?.id === "string" ? raw.id : null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, id, error: "Bridge request must be a JSON object." };
  }
  if (!id || !ID_RE.test(id)) {
    return { ok: false, id, error: "Bridge request id must be 4-64 chars of [A-Za-z0-9_-]." };
  }
  const action = raw.action;
  if (!ACTIONS.has(action)) {
    return { ok: false, id, error: `Unsupported bridge action: ${String(action ?? "")}.` };
  }
  const createdAt = Number(raw.createdAt);
  if (!Number.isFinite(createdAt)) {
    return { ok: false, id, error: "Bridge request is missing a numeric createdAt timestamp." };
  }
  if (nowMs - createdAt > ttlMs) {
    return { ok: false, id, error: "Bridge request expired before pickup." };
  }
  if (createdAt - nowMs > 60000) {
    return { ok: false, id, error: "Bridge request createdAt is too far in the future." };
  }
  let on = null;
  if (raw.on !== undefined && raw.on !== null && raw.on !== "") {
    if (typeof raw.on !== "string") {
      return { ok: false, id, error: "Bridge request `on` must be a machine name string." };
    }
    const trimmedOn = raw.on.trim();
    if (trimmedOn && trimmedOn.toLowerCase() !== "local") {
      if (!MACHINE_RE.test(trimmedOn)) {
        return { ok: false, id, error: `Invalid machine name in bridge request: ${trimmedOn}.` };
      }
      on = trimmedOn;
    }
  }
  const repo = typeof raw.repo === "string" ? raw.repo.trim() : "";
  if (!repo) {
    return { ok: false, id, error: "Bridge request requires a non-empty repo path." };
  }

  if (action === "create") {
    const branch = typeof raw.branch === "string" ? raw.branch.trim() : "";
    if (!branch) {
      return { ok: false, id, error: "Bridge create request requires a non-empty branch." };
    }
    return {
      ok: true,
      req: {
        id,
        action,
        repo,
        on,
        branch,
        base: typeof raw.base === "string" ? raw.base.trim() : "",
        name: typeof raw.name === "string" ? raw.name.trim() : "",
        select: raw.select === true,
        waitSetup: raw.waitSetup !== false,
        createdAt,
      },
    };
  }

  if (action === "remove") {
    const path = typeof raw.path === "string" ? raw.path.trim() : "";
    if (!path) {
      return { ok: false, id, error: "Bridge remove request requires a non-empty worktree path." };
    }
    return {
      ok: true,
      req: {
        id,
        action,
        repo,
        on,
        path,
        force: raw.force === true,
        closeSpace: raw.closeSpace !== false,
        createdAt,
      },
    };
  }

  return { ok: true, req: { id, action: "list", repo, on, createdAt } };
}

/**
 * Pick an explicit PowerMods Core API v2 `choice` object from `catalog().branches`.
 */
export function selectBridgeChoice(branches = [], branch, baseHint = "") {
  const list = Array.isArray(branches) ? branches : [];
  const want = String(branch ?? "").trim();
  const hint = String(baseHint ?? "").trim();

  const local = list.find((b) => !b.remote && b.ref === `refs/heads/${want}`);
  if (local) {
    const peer = list.find((b) => b.ref === local.upstream)
      ?? list.find((b) => b.remote === "origin" && b.name === want)
      ?? list.find((b) => b.remote && b.name === want);
    const target = peer ?? local;
    return {
      mode: "continue",
      branch: want,
      localOid: local.oid,
      ref: target.ref,
      oid: target.oid,
      remote: target.remote,
      name: target.name,
      offline: Boolean(target.offline),
    };
  }

  const remote = list.find((b) => b.remote === "origin" && b.name === want)
    ?? list.find((b) => b.remote && b.name === want);
  if (remote) {
    return {
      mode: "continue",
      branch: want,
      ref: remote.ref,
      oid: remote.oid,
      remote: remote.remote,
      name: remote.name,
      offline: Boolean(remote.offline),
    };
  }

  let base = null;
  if (hint) {
    if (hint.includes("/")) {
      base = list.find((b) => b.remote && `${b.remote}/${b.name}` === hint)
        ?? list.find((b) => b.ref === hint);
    }
    if (!base) base = list.find((b) => b.remote === "origin" && b.name === hint);
    if (!base) base = list.find((b) => !b.remote && b.ref === `refs/heads/${hint}`);
    if (!base) base = list.find((b) => b.name === hint);
  }
  if (!base) {
    const isProd = (b) => /^production(?:$|[-_/])/i.test(String(b?.name ?? ""));
    base = list.find((b) => b.remote === "origin" && b.name === "main")
      ?? list.find((b) => b.remote === "origin" && b.name === "master")
      ?? list.find((b) => b.remote && b.name === "main")
      ?? list.find((b) => b.remote && b.name === "master")
      ?? list.find((b) => !b.remote && b.ref === "refs/heads/main")
      ?? list.find((b) => !b.remote && b.ref === "refs/heads/master")
      ?? list.find((b) => b.highlight && !isProd(b))
      ?? list.find((b) => b.highlight)
      ?? list.find((b) => b.ref === "HEAD")
      ?? list[0];
  }
  if (!base) throw new Error(`No git base branch found for "${want}".`);

  return {
    mode: "new",
    ref: base.ref,
    oid: base.oid,
    remote: base.remote,
    name: base.name,
    offline: Boolean(base.offline),
  };
}

/** True when Git refuses `worktree remove` because the worktree contains initialized submodules. */
export function isSubmoduleRemoveRefusal(err) {
  return /submodules?\b.*cannot be (?:moved or )?removed/i.test(String(err ?? ""));
}
