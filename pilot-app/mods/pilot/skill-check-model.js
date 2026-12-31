// Pure state and selection helpers for Skill Availability in AgentDialog.
// Zero Herdr/GPUI imports so unit tests can import it directly under Node.js.

import { adaptPromptForAgent } from "./skills-client.js";

function defaultActionFor(item) {
  if (!item) return { action: "none", selectedBundles: [] };
  if (item.status === "available" || item.status === "conflict") {
    return { action: "none", selectedBundles: [] };
  }
  if (item.status === "missing_manifest") {
    return { action: "manifest", selectedBundles: [] };
  }
  if (item.status === "in_catalog") {
    const first = item.bundles?.[0]?.name ?? null;
    return first
      ? { action: "bundles", selectedBundles: [first] }
      : { action: "only", selectedBundles: [] };
  }
  if (item.status === "in_source") {
    return { action: "source", selectedBundles: [] };
  }
  return { action: "not_found", selectedBundles: [] };
}

/** Builds a normalized SkillCheck plan from an `inspect()` result, preserving user choices where still valid. */
export function buildSkillPlan(inspectResult, { target = "worktree", prevPlan = null } = {}) {
  const prevByLow = new Map();
  for (const p of prevPlan?.items ?? []) {
    prevByLow.set(String(p.name ?? "").toLowerCase(), p);
  }
  const persist = target === "space" ? Boolean(prevPlan?.persist) : false;
  const items = (inspectResult?.items ?? []).map((item) => {
    const def = defaultActionFor(item);
    const prev = prevByLow.get(String(item.name ?? "").toLowerCase());
    let action = def.action;
    let selectedBundles = def.selectedBundles;

    if (prev && (item.status === "missing_manifest" || item.status === "in_source")) {
      if (prev.action === "skip") action = "skip";
    } else if (prev && item.status === "in_catalog") {
      if (prev.action === "only" || prev.action === "skip") {
        action = prev.action;
        selectedBundles = [];
      } else if (prev.action === "bundles" && Array.isArray(prev.selectedBundles)) {
        const valid = new Set((item.bundles ?? []).map((b) => b.name));
        const kept = prev.selectedBundles.filter((b) => valid.has(b));
        if (kept.length) {
          action = "bundles";
          selectedBundles = kept;
        }
      }
    }
    return { ...item, action, selectedBundles };
  });

  return {
    available: Boolean(inspectResult?.available),
    loading: false,
    error: inspectResult?.error ?? null,
    catalogProblem: inspectResult?.catalogProblem ?? null,
    cloneError: inspectResult?.cloneError ?? null,
    warnings: Array.isArray(inspectResult?.warnings) ? [...inspectResult.warnings] : [],
    target,
    persist,
    items,
    knownSkills: Array.isArray(inspectResult?.knownSkills) ? [...inspectResult.knownSkills] : [],
  };
}

function updateItem(plan, skillName, updater) {
  if (!plan) return plan;
  const low = String(skillName ?? "").toLowerCase();
  return {
    ...plan,
    items: (plan.items ?? []).map((item) =>
      String(item.name ?? "").toLowerCase() === low ? updater(item) : item,
    ),
  };
}

/** Multi-select toggles a candidate Bundle for an `in_catalog` skill; empty selection becomes `skip`. */
export function toggleBundle(plan, skillName, bundleName) {
  return updateItem(plan, skillName, (item) => {
    if (item.status !== "in_catalog") return item;
    const valid = new Set((item.bundles ?? []).map((b) => b.name));
    if (!valid.has(bundleName)) return item;
    const cur = item.action === "bundles" ? [...(item.selectedBundles ?? [])] : [];
    const next = cur.includes(bundleName) ? cur.filter((b) => b !== bundleName) : [...cur, bundleName];
    return next.length
      ? { ...item, action: "bundles", selectedBundles: next }
      : { ...item, action: "skip", selectedBundles: [] };
  });
}

/** Selects linking only the single skill instead of a full Bundle. */
export function selectOnlySkill(plan, skillName) {
  return updateItem(plan, skillName, (item) => (
    item.status === "in_catalog" ? { ...item, action: "only", selectedBundles: [] } : item
  ));
}

/** Toggles between `skip` and the item's default action. */
export function toggleSkip(plan, skillName) {
  return updateItem(plan, skillName, (item) => {
    if (item.action === "none" || item.action === "not_found") return item;
    if (item.action === "skip") return { ...item, ...defaultActionFor(item) };
    return { ...item, action: "skip", selectedBundles: [] };
  });
}

/** Flips `persist` only for Open space; always forces `false` for new worktrees. */
export function togglePersist(plan, target = "worktree") {
  if (!plan) return plan;
  if (target !== "space") return { ...plan, target, persist: false };
  return { ...plan, target, persist: !plan.persist };
}

/** Resolves the payload for `skillsService.ensure(...)`, or null when nothing needs linking. */
export function resolveApplyPayload(plan, { target = "worktree" } = {}) {
  const bundles = new Set();
  const skills = new Set();
  const repos = {};

  for (const item of plan?.items ?? []) {
    if (item.action === "bundles") {
      for (const b of item.selectedBundles ?? []) if (b) bundles.add(b);
    } else if (item.action === "only" || item.action === "manifest" || item.action === "source") {
      if (item.name) {
        skills.add(item.name);
        if (item.sourceRepo) repos[item.name] = item.sourceRepo;
      }
    }
  }
  if (!bundles.size && !skills.size) return null;
  return {
    bundles: [...bundles],
    skills: [...skills],
    repos,
    persist: target === "space" ? Boolean(plan?.persist) : false,
  };
}

/** True when any item in the plan has an active link action selected. */
export function hasPendingApply(plan) {
  return Boolean(resolveApplyPayload(plan, { target: plan?.target ?? "worktree" }));
}

/** Adapts leading `/skill` invocations to `$skill` for Codex using inspected known skills (or non-builtins when unavailable). */
export function codexRewriteFor(prompt, agentKey, plan) {
  if (String(agentKey ?? "").trim().toLowerCase() !== "codex") {
    return { text: String(prompt ?? ""), rewritten: [] };
  }
  let recognized = null;
  if (plan?.available) {
    const names = new Set((plan.knownSkills ?? []).map((s) => String(s).toLowerCase()));
    for (const item of plan.items ?? []) {
      if (item.status !== "not_found" && item.name) names.add(String(item.name).toLowerCase());
    }
    recognized = [...names];
  }
  return adaptPromptForAgent(prompt, agentKey, recognized);
}

/** The choices of a plan in a form that can be saved and given back as `prevPlan`. */
export function planChoices(plan, previous = null) {
  const byName = new Map((previous?.items ?? []).map((x) => [String(x.name).toLowerCase(), x]));
  for (const x of plan?.items ?? []) {
    byName.set(String(x.name).toLowerCase(), { name: x.name, action: x.action, selectedBundles: [...(x.selectedBundles ?? [])] });
  }
  return { persist: Boolean(plan?.persist), items: [...byName.values()] };
}
