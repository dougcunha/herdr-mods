// Helper for auto-linking a repository's Manifest (skills.yaml) inside a newly created worktree.
// Pure/injectable so it can be unit-tested without mocking Herdr runtime APIs.

/**
 * Invokes `service.syncManifest` when enabled and available.
 * Never throws: failures emit a warning notification and return `{ synced: false, note }`.
 */
export async function syncWorktreeSkills({ path, on = null, enabled = true, service = null, notifyFn = null }) {
  if (!enabled || !service) return { synced: false, note: null };
  try {
    const res = await service.syncManifest({ project: path, on });
    if (res?.ok !== false) {
      return {
        synced: !res?.skipped,
        linked: res?.linked?.length ?? 0,
        converted: res?.converted?.length ?? 0,
        note: null,
      };
    }
    const detail = Array.isArray(res.errors) && res.errors.length ? res.errors.join("; ") : (res.reason || "sync failed");
    const note = `Skills sync warning: ${detail}`;
    notifyFn?.({ title: "Worktree skills sync", body: note, level: "warning", timeout: 6000 });
    return { synced: false, note };
  } catch (e) {
    const note = `Skills sync warning: ${String(e?.message ?? e)}`;
    notifyFn?.({ title: "Worktree skills sync", body: note, level: "warning", timeout: 6000 });
    return { synced: false, note };
  }
}

/** The `prepare` step of a bridge request that names extra skills or bundles, else undefined. */
export function skillsPrepare({ skills = [], bundles = [], repos = {} } = {}, { service = null, notifyFn = null } = {}) {
  if (!skills.length && !bundles.length) return undefined;
  const warn = (body) => notifyFn?.({ title: "Skills link warning", body, level: "warning", timeout: 6000 });
  return async ({ path, on = null }) => {
    if (!service) return warn("Skill Bundles is not running: the extra skills were not linked.");
    try {
      const res = await service.ensure({ project: path, on, skills, bundles, repos, persist: false });
      if (res && !res.ok) warn((res.errors ?? []).join("; ") || "Could not link extra skills.");
    } catch (e) {
      warn(String(e?.message ?? e));
    }
  };
}
