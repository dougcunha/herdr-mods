// Shared Skill Availability service registered on globalThis.skillBundles.
// Allows agent-launching mods (and powermods-core worktree sync) to inspect and ensure
// skill Links without duplicating Catalog, Clone, Manifest, or remote machine logic.

import { shared, setShared } from "herdr";
import * as C from "./catalog.js";
import { writeFileOn } from "./remote.js";
import { formatManifest, sameRepo, withSkills, withSource } from "./manifest.js";
import { extractPromptSkills, adaptPromptForAgent } from "./skills-client.js";

export const VERSION = 1;
const JOB_STALE_MS = 150 * 1000;
const KEY_CATALOG = "skill-bundles.catalog";
const KEY_CLONE = "skill-bundles.clone";
const KEY_CLONES = "skill-bundles.clones";
const KEY_CHOICE = "skill-bundles.choice";
const KEY_GIT_URL = "skill-bundles.gitUrl";
const KEY_JOB = "skill-bundles.job";
const KEY_CHANGED = "skill-bundles.changed";

const sameSlug = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
const projectKey = (on, root) => `${on ?? ""}|${root}`;
const normDir = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

function manifestCatalog(text) {
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "");
    const m = /^catalog:\s*(.*?)\s*$/i.exec(line);
    if (m) return m[1].trim().replace(/^["']+|["']+$/g, "") || null;
  }
  return null;
}

/** Injectable factory so tests can exercise service logic without Herdr runtime mocks. */
export function createService({ isOff = () => false, sharedFn = shared, setSharedFn = setShared, catalog = C, writeFile = writeFileOn } = {}) {
  const activeJob = () => {
    const j = sharedFn(KEY_JOB);
    return j && Date.now() - (j.at ?? 0) < JOB_STALE_MS ? j : null;
  };

  async function resolveProjectContext(project, on = null) {
    const rawRoot = normDir(project);
    if (!rawRoot) return { error: "Missing project directory." };
    const top = typeof catalog.gitRoot === "function"
      ? await catalog.gitRoot(rawRoot, on).catch(() => null)
      : null;
    const root = normDir(top || rawRoot);

    const place = await catalog.place(on);
    const there = place.shared ?? {};
    const setting = (key) => {
      const v = String(there[key] ?? "").trim();
      return v || String(sharedFn(key) ?? "").trim();
    };
    let manifestText = null;
    try { manifestText = await catalog.readOn(`${root}/skills.yaml`, on); }
    catch (e) { return { error: String(e?.message ?? e) }; }

    const def = catalog.repoSlug(setting(KEY_CATALOG));
    const named = manifestText != null ? catalog.repoSlug(manifestCatalog(manifestText)) : null;
    const chosen = manifestText == null ? catalog.repoSlug((sharedFn(KEY_CHOICE) ?? {})[projectKey(on, root)]) : null;
    const slug = named ?? chosen ?? def;

    const isDefault = slug ? sameSlug(slug, def) : false;
    const table = on ? there[KEY_CLONES] : sharedFn(KEY_CLONES);
    const row = slug
      ? (Array.isArray(table) ? table : []).find((r) => r && sameSlug(catalog.repoSlug(r.name), slug) && String(r.folder ?? "").trim())
      : null;
    const old = isDefault ? (on ? there[KEY_CLONE] : sharedFn(KEY_CLONE)) : "";
    const own = normDir(row?.folder ?? old ?? "");
    const clone = slug ? (own || `${place.cache}/${slug}`) : null;

    if (clone && !own) {
      const hasCatalog = (await catalog.readOn(`${clone}/bundles.yaml`, on).catch(() => null)) !== null;
      if (!hasCatalog) {
        const cloneErr = await catalog.ensureClone(slug, clone, isDefault ? setting(KEY_GIT_URL) : "", on);
        if (cloneErr) return { root, manifestText, sourcesRoot: place.sourcesRoot, clone: null, catalogAs: slug, cloneError: cloneErr };
      }
    }
    return { root, manifestText, sourcesRoot: place.sourcesRoot, clone, catalogAs: slug, cloneError: null };
  }

  async function inspect({ project, on = null, agent = "", accountDir = null, projected = false, skills = [], prompt = "" } = {}) {
    if (isOff()) return { available: false, reason: "disabled", error: "Skill Bundles is disabled.", items: [], knownSkills: [] };
    const wanted = extractPromptSkills(prompt, skills);
    const ctx = await resolveProjectContext(project, on);
    if (ctx.error) return { available: false, error: ctx.error, items: [], knownSkills: [] };
    const res = await catalog.linkScript({
      op: "availability",
      project: ctx.root,
      clone: ctx.clone,
      catalogAs: ctx.catalogAs,
      sourcesRoot: ctx.sourcesRoot,
      skills: wanted,
      agent,
      accountDir,
      projected: Boolean(projected),
    }, on);
    if (res?.error) return { available: false, error: res.error, items: [], knownSkills: [] };
    return ctx.cloneError ? { ...res, cloneError: ctx.cloneError } : res;
  }

  async function persistToManifest(ctx, on, { bundles = [], skills = [], repos = {} }) {
    const info = await catalog.linkScript({
      op: "read",
      project: ctx.root,
      clone: ctx.clone,
      catalogAs: ctx.catalogAs,
      sourcesRoot: ctx.sourcesRoot,
    }, on);
    if (info?.error) return { ok: false, error: info.error };
    if (info?.catalogProblem) return { ok: false, catalogProblem: info.catalogProblem, error: `Catalog mismatch: ${info.catalogProblem.wanted}` };
    const catRepo = info?.catalog?.repo || ctx.catalogAs || "";
    let next = info?.manifest
      ? { catalog: info.manifest.catalog ?? null, bundles: [...info.manifest.bundles], skills: [...(info.manifest.skills ?? [])], sources: info.manifest.sources.map((s) => ({ repo: s.repo, skills: [...s.skills] })) }
      : { catalog: null, bundles: ["core"], skills: [], sources: [] };
    for (const b of bundles) {
      if (b && !next.bundles.includes(b)) next.bundles.push(b);
    }
    const catalogSkills = [];
    const bySource = new Map();
    for (const sk of skills) {
      const repo = repos?.[sk];
      if (repo && (!catRepo || !sameRepo(repo, catRepo))) {
        const list = bySource.get(repo) ?? [];
        list.push(sk);
        bySource.set(repo, list);
      } else {
        catalogSkills.push(sk);
      }
    }
    if (catalogSkills.length) next = withSkills(next, catalogSkills);
    for (const [repo, list] of bySource) next = withSource(next, repo, list);
    await writeFile(on, `${ctx.root}/skills.yaml`, formatManifest(next), ctx.manifestText);
    return { ok: true, manifest: next };
  }

  async function ensure({ project, on = null, skills = [], bundles = [], repos = {}, persist = false, projected = false, target = null } = {}) {
    if (isOff()) return { ok: false, linked: [], converted: [], persisted: false, errors: ["Skill Bundles is disabled."] };
    const effectivePersist = (projected || target === "worktree") ? false : Boolean(persist);
    const busy = activeJob();
    if (busy) return { ok: false, linked: [], converted: [], persisted: false, errors: [`Skill Bundles is busy (${busy.label || "sync"}). Try again.`] };
    const ctx = await resolveProjectContext(project, on);
    if (ctx.error) return { ok: false, linked: [], converted: [], persisted: false, errors: [ctx.error] };

    const reqSkills = Array.isArray(skills) ? skills.map((s) => String(s ?? "").trim()).filter(Boolean) : [];
    const reqBundles = Array.isArray(bundles) ? bundles.map((b) => String(b ?? "").trim()).filter(Boolean) : [];
    const needsCatalog = reqBundles.length > 0 || reqSkills.some((s) => !repos?.[s] || (ctx.catalogAs && sameRepo(repos[s], ctx.catalogAs)));
    if (needsCatalog && !ctx.clone) {
      return { ok: false, linked: [], converted: [], persisted: false, errors: [ctx.cloneError || "Catalog clone is unavailable."] };
    }

    // Re-check after awaiting resolveProjectContext to close the TOCTOU window before acquiring KEY_JOB.
    const busyAfter = activeJob();
    if (busyAfter) {
      return { ok: false, linked: [], converted: [], persisted: false, errors: [`Skill Bundles is busy (${busyAfter.label || "sync"}). Try again.`] };
    }

    setSharedFn(KEY_JOB, { project: ctx.root, label: "Linking skills", at: Date.now() });
    try {
      const bundleSkillNames = [];
      if (reqBundles.length && ctx.clone) {
        const cat = await catalog.linkScript({ op: "catalog", clone: ctx.clone }, on);
        if (cat?.error) return { ok: false, linked: [], converted: [], persisted: false, errors: [cat.error] };
        const map = new Map(cat?.catalog?.bundles ?? []);
        for (const b of reqBundles) {
          for (const s of map.get(b) ?? []) bundleSkillNames.push(s);
        }
      }
      const toLink = [...new Set([...reqSkills, ...bundleSkillNames])];
      if (!toLink.length && !reqBundles.length) return { ok: true, linked: [], converted: [], persisted: false, errors: [] };

      let persisted = false;
      if (effectivePersist) {
        const pRes = await persistToManifest(ctx, on, { bundles: reqBundles, skills: reqSkills, repos });
        if (!pRes.ok) return { ok: false, linked: [], converted: [], persisted: false, catalogProblem: pRes.catalogProblem ?? null, errors: [pRes.error] };
        persisted = true;
      }

      const res = await catalog.linkScript({
        op: "apply",
        project: ctx.root,
        clone: ctx.clone,
        catalogAs: ctx.catalogAs,
        sourcesRoot: ctx.sourcesRoot,
        link: toLink,
        extra: effectivePersist ? [] : toLink,
        repos: repos ?? {},
        remove: [],
      }, on);
      if (res?.error) return { ok: false, linked: [], converted: [], persisted, errors: [res.error] };
      const linked = res?.linked ?? [];
      const converted = res?.converted ?? [];
      const errors = res?.errors ?? [];
      if (linked.length || converted.length || persisted) {
        setSharedFn(KEY_CHANGED, { project: ctx.root, at: Date.now() });
      }
      return { ok: errors.length === 0, linked, converted, persisted, errors };
    } finally {
      setSharedFn(KEY_JOB, null);
    }
  }

  async function syncManifest({ project, on = null } = {}) {
    if (isOff()) return { ok: true, skipped: true, reason: "disabled", linked: [], converted: [], errors: [] };
    const rawRoot = normDir(project);
    if (!rawRoot) return { ok: false, skipped: false, reason: "no_project", linked: [], converted: [], errors: ["Missing project directory."] };
    const top = typeof catalog.gitRoot === "function"
      ? await catalog.gitRoot(rawRoot, on).catch(() => null)
      : null;
    const root = normDir(top || rawRoot);
    const manifestText = await catalog.readOn(`${root}/skills.yaml`, on).catch(() => null);
    if (manifestText == null) return { ok: true, skipped: true, reason: "no_manifest", linked: [], converted: [], errors: [] };
    const ctx = await resolveProjectContext(root, on);
    if (ctx.error) return { ok: false, skipped: false, reason: "context_error", linked: [], converted: [], errors: [ctx.error] };
    if (ctx.cloneError) return { ok: false, skipped: false, reason: "clone_error", linked: [], converted: [], errors: [ctx.cloneError] };
    const res = await catalog.linkScript({
      op: "sync-manifest",
      project: ctx.root,
      clone: ctx.clone,
      catalogAs: ctx.catalogAs,
      sourcesRoot: ctx.sourcesRoot,
    }, on);
    if (res?.error) return { ok: false, skipped: false, reason: "script_error", linked: [], converted: [], errors: [res.error] };
    if ((res?.linked?.length ?? 0) > 0 || (res?.converted?.length ?? 0) > 0) {
      setSharedFn(KEY_CHANGED, { project: ctx.root, at: Date.now() });
    }
    return res;
  }

  return {
    version: VERSION,
    alive: () => !isOff(),
    extractPromptSkills,
    adaptPromptForAgent,
    inspect,
    ensure,
    syncManifest,
  };
}

export function registerService(isOffFn) {
  globalThis.skillBundles = createService({ isOff: isOffFn });
}
