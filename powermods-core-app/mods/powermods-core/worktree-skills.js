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
