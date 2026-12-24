import test from "node:test";
import assert from "node:assert/strict";
import { isProduction, productionBase, suggestBase, dropSuggestion, baseWarning, spaceWarning } from "../issues-app/mods/issues/hotfix-base.js";

const at = (remote, name, more = {}) => ({ remote, name, ref: remote ? `refs/remotes/${remote}/${name}` : `refs/heads/${name}`, ...more });
const master = at("origin", "master"), production = at("origin", "production"), scripts = at("origin", "production-scripts");
const picker = (branches, fresh = true) => ({ data: { branches }, picked: null, options: () => ({ fresh }) });

test("production branches", () => {
  for (const name of ["production", "production-scripts", "production/pos"]) assert.ok(isProduction(name), name);
  for (const name of ["master", "productions", "feat/production", undefined]) assert.ok(!isProduction(name), String(name));
});

test("only a single, current production branch of origin is picked", () => {
  assert.equal(productionBase([master, production, at(undefined, "production"), at("fork", "production")]), production);
  assert.equal(productionBase([master, production, scripts]), null);
  assert.equal(productionBase([master]), null);
  assert.equal(productionBase([{ ...production, offline: true }]), null);
});

test("the suggestion never replaces a pick and does not come back after Change", () => {
  const p = picker([master, production]);
  suggestBase(p, "b");
  assert.equal(p.picked.ref, production.ref);
  p.picked = null;
  suggestBase(p, "b");
  assert.equal(p.picked, null);
  const own = picker([master, production]), mine = own.picked = { ref: master.ref, branch: null };
  suggestBase(own, "b");
  dropSuggestion(own);
  assert.equal(own.picked, mine);
  const existing = picker([production], false);
  suggestBase(existing, "b");
  assert.equal(existing.picked, null);
});

test("another mode drops the suggestion, and the hotfix mode picks it again", () => {
  const p = picker([master, production]);
  suggestBase(p, "b");
  dropSuggestion(p);
  assert.equal(p.picked, null);
  suggestBase(p, "b");
  assert.equal(p.picked.ref, production.ref);
});

test("the warning names a base that is not production", () => {
  assert.equal(baseWarning(null), null);
  assert.equal(baseWarning({ ...production, mode: "new" }), null);
  assert.match(baseWarning({ ...master, mode: "new" }), /^origin\/master is not/);
  assert.match(baseWarning({ ...production, mode: "continue" }), /exists already/);
});

test("an open space warns unless it is on a production branch", () => {
  assert.equal(spaceWarning("production-scripts"), null);
  assert.match(spaceWarning("master"), /on master/);
  assert.match(spaceWarning(null), /unknown/);
});

