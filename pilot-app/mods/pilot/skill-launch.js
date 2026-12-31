// Skill availability for a Pilot task: the parameters of the check, and the linking at launch.
// Zero herdr/gpui imports: tested directly with `node --test`.

import { maybeSkillsService, extractPromptSkills } from "./skills-client.js";
import { buildSkillPlan, resolveApplyPayload } from "./skill-check-model.js";
import { findRepoPath } from "./model.js";
import { resolveShareRoot } from "./scheduler.js";

/** What the skill check of a task looks at. `folderOf(spaceId)` gives the folder of an open space. */
export function skillParams(task, batch, repoCatalog = [], folderOf = () => null) {
  const wt = task.worktree ?? {};
  const on = task.machine && task.machine !== "local" ? task.machine : null;
  let project = null;
  let projected = true;
  if (wt.mode === "existing") {
    project = wt.existingPath || folderOf(wt.existingSpaceId) || null;
    projected = false;
  } else if (wt.mode === "share") {
    const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
    const root = resolveShareRoot(task, map);
    if (root && root !== task) {
      const made = root.runtime?.worktreePath
        || (root.worktree?.mode === "existing" ? root.worktree.existingPath || folderOf(root.worktree.existingSpaceId) : "");
      projected = !made;
      project = made || findRepoPath(root, repoCatalog, on) || null;
    }
  } else {
    project = findRepoPath(task, repoCatalog, on) || null;
  }
  return {
    agent: String(task.agent?.provider || "claude"),
    accountDir: task.agent?.accountDir || null,
    target: wt.mode === "existing" || wt.mode === "share" ? "space" : "worktree",
    project,
    on,
    projected,
  };
}

/** The skill plan of a launch with the choices saved on the task, or null when there is nothing to check. */
export async function inspectSkills({ prompt, agent, accountDir, target, project, on, projected, choices = null }) {
  const skills = extractPromptSkills(prompt);
  const svc = maybeSkillsService();
  if (!skills.length || !svc || !project) return null;
  const res = await svc.inspect({ project, on, agent, accountDir, projected, skills }).catch(() => null);
  return res?.available ? buildSkillPlan(res, { target, prevPlan: choices }) : null;
}

/** Links the skills of a plan in `project`. Returns "" on success, else the reason. */
export async function linkSkills(plan, { target, project, on }) {
  const payload = plan ? resolveApplyPayload(plan, { target }) : null;
  const svc = maybeSkillsService();
  if (!payload || !svc || !project) return "";
  const res = await svc.ensure({ project, on, ...payload });
  return res && !res.ok ? (res.errors ?? []).join("; ") || "Could not link required skills." : "";
}

const quote = (list) => `"${list.join(",")}"`;

/** The `bridge-client.mjs create` flags that link the skills of a payload. */
export function bridgeSkillFlags({ skills = [], bundles = [], repos = {} }) {
  const pairs = Object.entries(repos).map(([name, repo]) => `${name}=${repo}`);
  return [
    ...(skills.length ? [`--skills ${quote(skills)}`] : []),
    ...(bundles.length ? [`--bundles ${quote(bundles)}`] : []),
    ...(pairs.length ? [`--skill-repos ${quote(pairs)}`] : []),
  ].join(" ");
}

/**
 * Skills for an Orchestrator batch: an existing folder is linked now, and a new worktree gets
 * `flags[taskId]` for its bridge `create` command (its shared tasks add to it).
 */
export async function orchestratorSkills(batch, repoCatalog = [], folderOf = () => null) {
  const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
  const wanted = new Map();
  const errors = [];
  for (const task of batch?.tasks ?? []) {
    const params = skillParams(task, batch, repoCatalog, folderOf);
    const plan = await inspectSkills({ ...params, prompt: task.command?.text ?? "", choices: task.skillChoices });
    const payload = plan ? resolveApplyPayload(plan, { target: params.target }) : null;
    if (!payload) continue;
    const root = (task.worktree?.mode === "share" && resolveShareRoot(task, map)) || task;
    if ((root.worktree?.mode ?? "new") === "new") {
      const all = wanted.get(root.id) ?? { skills: new Set(), bundles: new Set(), repos: {} };
      payload.skills.forEach((x) => all.skills.add(x));
      payload.bundles.forEach((x) => all.bundles.add(x));
      Object.assign(all.repos, payload.repos);
      wanted.set(root.id, all);
    } else {
      const error = await linkSkills(plan, params);
      if (error) errors.push(`${task.key || task.title}: ${error}`);
    }
  }
  const flags = Object.fromEntries([...wanted].map(([id, x]) => [id, bridgeSkillFlags({ skills: [...x.skills], bundles: [...x.bundles], repos: x.repos })]));
  return { flags, errors };
}
