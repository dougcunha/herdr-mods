// The base of the "SDD hotfix" mode of Start agent: a hotfix starts at the production branch, so
// unfinished work of the main branch does not go to production. No herdr imports: tested with node.

// "production", or one branch per package such as "production-scripts".
export const isProduction = (name) => /^production(?:$|[-_/])/i.test(String(name ?? ""));

// The base to pick for the person: origin's production branch, only when there is exactly one and it
// is up to date. With more than one, the package decides, so the person picks.
export function productionBase(branches) {
  const all = (branches ?? []).filter((b) => b.remote === "origin" && isProduction(b.name));
  return all.length === 1 && !all[0].offline && !all[0].disabled ? all[0] : null;
}

// Picks that base once per list of branches, for a new branch only. A pick of the person stays, and
// "Change" does not bring this one back.
export function suggestBase(picker, branch) {
  if (!picker?.data || picker.hotfixData === picker.data || !branch) return;
  if (!picker.options(branch).fresh) return;
  picker.hotfixData = picker.data;
  if (picker.picked) return;
  const base = productionBase(picker.data.branches);
  if (base) picker.picked = picker.hotfixPick = { ref: base.ref, branch: null };
}

// Another mode does not keep the base that suggestBase picked.
export function dropSuggestion(picker) {
  if (!picker) return;
  if (picker.hotfixPick && picker.picked === picker.hotfixPick) picker.picked = null;
  picker.hotfixPick = picker.hotfixData = null;
}

// Why the chosen base is wrong for a hotfix, or null. `choice` is BasePicker.choice().
export function baseWarning(choice) {
  if (!choice) return null;
  if (choice.mode === "continue") return "This branch exists already: make sure that it started at the production branch.";
  return isProduction(choice.name) ? null : `${choice.remote ? `${choice.remote}/` : ""}${choice.name} is not a production branch: unfinished work in it can go to production.`;
}

// The same for "Open space": the agent starts on the branch that the space has now.
export function spaceWarning(branch) {
  if (isProduction(branch)) return null;
  const now = branch ? `The space is on ${branch}, not a production branch` : "The branch of the space is unknown";
  return `${now}: unfinished work in it can go to production.`;
}
