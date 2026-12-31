// Proactive inline Skill Availability checker for AgentDialog (issues-app).
// Runs debounced inspections via globalThis.skillBundles without writing anything to disk
// until the user clicks Start agent.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, shared, setShared } from "herdr";
import { maybeSkillsService, extractPromptSkills } from "./skills-client.js";
import {
  buildSkillPlan,
  toggleBundle,
  selectOnlySkill,
  toggleSkip,
  togglePersist,
  resolveApplyPayload,
  hasPendingApply,
  codexRewriteFor,
} from "./skill-check-model.js";

const DEBOUNCE_MS = 250;

export class SkillCheck {
  constructor() {
    this.seq = 0;
    this.reqSkills = [];
    this.plan = null;
    this.loading = false;
    this.serviceMissing = false;
    this.lastKey = "";
    this.prompt = "";
    this.agentKey = "";
    this.target = "worktree";
    this.seed = null;
    this.onChange = null;
  }

  // A chip changed the plan: the owner can keep the choice (Pilot stores it in the task).
  changed(cx) {
    this.onChange?.(this.plan, cx);
    cx.notify();
  }

  schedule(cx, { prompt = "", agent = "", accountDir = null, target = "worktree", project = null, on = null, projected = true, seed = null }) {
    this.seed = seed;
    this.prompt = prompt;
    this.agentKey = agent;
    this.target = target;
    const req = extractPromptSkills(prompt);
    if (!req.length) {
      const had = this.reqSkills.length || this.plan || this.loading || this.serviceMissing;
      this.reqSkills = [];
      this.plan = null;
      this.loading = false;
      this.serviceMissing = false;
      this.lastKey = "";
      this.seq++;
      if (had) cx.notify();
      return;
    }

    const key = JSON.stringify([req, agent, accountDir, target, project, on, projected]);
    if (key === this.lastKey && (this.loading || this.plan || this.serviceMissing)) {
      if (this.plan) this.plan = { ...this.plan, target, persist: target === "space" ? this.plan.persist : false };
      return;
    }
    this.lastKey = key;
    this.reqSkills = req;

    const svc = maybeSkillsService();
    if (!svc) {
      this.serviceMissing = true;
      this.plan = null;
      this.loading = false;
      this.seq++;
      cx.notify();
      return;
    }

    this.serviceMissing = false;
    this.loading = true;
    const n = ++this.seq;
    cx.notify();

    cx.spawn(async (cx) => {
      await cx.sleep(DEBOUNCE_MS);
      if (n !== this.seq) return;
      if (!project) {
        this.loading = false;
        cx.notify();
        return;
      }
      let res;
      try {
        res = await svc.inspect({ project, on, agent, accountDir, projected, skills: req });
      } catch (e) {
        res = { available: false, error: String(e?.message ?? e) };
      }
      if (n !== this.seq) return;
      this.plan = res?.available
        ? buildSkillPlan(res, { target, prevPlan: this.seed ?? this.plan })
        : {
          available: false,
          error: String(res?.error ?? "Could not check skills."),
          catalogProblem: null,
          cloneError: null,
          warnings: [],
          target,
          persist: false,
          items: [],
          knownSkills: [],
        };
      this.loading = false;
      cx.notify();
    });
  }

  applyPayload(target) {
    return resolveApplyPayload(this.plan, { target });
  }

  preparePrompt(prompt, agentKey) {
    return codexRewriteFor(prompt, agentKey, this.plan);
  }

  // `ui`: hint, button, chip, plus the text sizes `fs` and `icon(name, color, size)` of the host mod.
  render(t, ui) {
    const { fs, icon } = ui;
    if (!this.reqSkills.length) return null;
    const isDisabled = () => {
      const v = shared("herdr-mods.disabled");
      return Array.isArray(v) && v.includes("skill-bundles");
    };
    const openHub = () => {
      if (isDisabled()) {
        setShared("mods-hub", { ...(shared("mods-hub") ?? {}), tab: "mods" });
        run("mod.open", { name: "mods-hub" });
        return;
      }
      run("skill-bundles.open");
    };
    const rw = codexRewriteFor(this.prompt, this.agentKey, this.plan);
    const codexNote = rw.rewritten.length
      ? ui.hint(`Sent as ${rw.rewritten.map((s) => `$${s}`).join(", ")} for Codex.`)
      : null;

    if (this.loading && !this.plan) {
      return v_flex().gap(4)
        .child(ui.hint(`Checking skills (${this.reqSkills.map((s) => `/${s}`).join(", ")})…`))
        .when(Boolean(codexNote), (e) => e.child(codexNote));
    }

    if (this.serviceMissing) {
      const disabled = isDisabled();
      return v_flex().gap(6)
        .child(h_flex().gap(8).items_center().px(10).py(7).rounded(6).bg(t.ansi3 + "1a").text_size(fs.meta).text_color(t.foreground)
          .child(icon("alert", t.ansi3, 13))
          .child(div().flex_1().min_w(0).child(`Skill Bundles is off or unavailable — skills (${this.reqSkills.map((s) => `/${s}`).join(", ")}) were not verified.`))
          .child(ui.button("sb-missing-open", disabled ? "Enable in PowerMods" : "Open Skill Bundles", "link", true, openHub)))
        .when(Boolean(codexNote), (e) => e.child(codexNote));
    }

    const plan = this.plan;
    if (!plan) return codexNote ? v_flex().gap(4).child(codexNote) : null;

    const warnRow = (id, msg) => h_flex().gap(8).items_center().px(10).py(7).rounded(6).bg(t.ansi3 + "1a").text_size(fs.meta).text_color(t.foreground)
      .child(icon("alert", t.ansi3, 13))
      .child(div().flex_1().min_w(0).child(msg))
      .child(ui.button(id, "Open Skill Bundles", "link", true, openHub));

    const blocks = [];
    if (plan.error) blocks.push(warnRow("sb-err-open", `Could not check skills: ${plan.error}`));
    if (plan.cloneError) blocks.push(warnRow("sb-clone-open", `Catalog clone unavailable: ${plan.cloneError}`));
    if (plan.catalogProblem) {
      blocks.push(warnRow("sb-cat-open", `Catalog mismatch (${plan.catalogProblem.wanted ?? "invalid"}). Open Skill Bundles to inspect.`));
    }
    for (const w of plan.warnings ?? []) {
      blocks.push(ui.hint(`Skill check warning: ${w}`));
    }

    const items = plan.items ?? [];
    const ready = items.filter((x) => x.status === "available" || x.status === "conflict");
    const resolvable = items.filter((x) => x.status === "missing_manifest" || x.status === "in_catalog" || x.status === "in_source");
    const missing = items.filter((x) => x.status === "not_found");
    const where = this.target === "worktree" ? "this worktree" : "this space";
    const agentLabel = this.agentKey || "this agent";

    for (const item of ready) {
      const detail = item.status === "conflict"
        ? "local skill kept"
        : item.foundIn === "manifest"
          ? "linked from skills.yaml on start"
          : item.foundIn === "tracked_local"
            ? "tracked in repository"
            : item.foundIn === "account"
              ? "found in account folder"
              : item.foundIn === "global"
                ? "found globally"
                : "ready";
      blocks.push(h_flex().gap(6).items_center().text_size(fs.tiny).text_color(t.muted)
        .child(icon("check", t.ansi2, 11))
        .child(div().child(`Skill /${item.name} ready · ${detail}`)));
    }

    for (const item of resolvable) {
      const chips = [];
      if (item.status === "in_catalog") {
        for (const b of item.bundles ?? []) {
          const on = item.action === "bundles" && (item.selectedBundles ?? []).includes(b.name);
          chips.push(ui.chip(
            `sk-${item.name}-b-${b.name}`,
            `Bundle: ${b.name} (${b.missingCount} missing)`,
            on,
            (cx) => { this.plan = toggleBundle(this.plan, item.name, b.name); this.changed(cx); },
          ));
        }
        chips.push(ui.chip(
          `sk-${item.name}-only`,
          `Only ${item.name}`,
          item.action === "only",
          (cx) => { this.plan = selectOnlySkill(this.plan, item.name); this.changed(cx); },
        ));
      } else if (item.status === "in_source") {
        chips.push(ui.chip(
          `sk-${item.name}-src`,
          `Link from ${item.sourceRepo}`,
          item.action === "source",
          (cx) => { this.plan = toggleSkip(this.plan, item.name); this.changed(cx); },
        ));
      } else if (item.status === "missing_manifest") {
        chips.push(ui.chip(
          `sk-${item.name}-man`,
          "Link from skills.yaml",
          item.action === "manifest",
          (cx) => { this.plan = toggleSkip(this.plan, item.name); this.changed(cx); },
        ));
      }
      chips.push(ui.chip(
        `sk-${item.name}-skip`,
        "Skip",
        item.action === "skip",
        (cx) => { this.plan = toggleSkip(this.plan, item.name); this.changed(cx); },
      ));

      blocks.push(v_flex().gap(6).px(10).py(8).rounded(6).border_1().border_color(t.border).bg(t.background)
        .child(div().text_size(fs.meta).text_color(t.foreground).child(`Skill /${item.name} is missing for ${agentLabel} in ${where}`))
        .child(h_flex().gap(6).flex_wrap().children(chips))
        .child(ui.hint(item.action === "skip"
          ? "Skipped — nothing will be linked for this skill."
          : "Linked as Extra skill on start (.git/info/exclude, git stays clean).")));
    }

    if (this.target === "space" && hasPendingApply(plan)) {
      blocks.push(h_flex().id("sk-persist").gap(6).items_center().cursor_pointer()
        .on_click((_e, cx) => { this.plan = togglePersist(this.plan, this.target); this.changed(cx); })
        .child(div().size(14).rounded(3).border_1().border_color(plan.persist ? t.accent : t.border)
          .when(Boolean(plan.persist), (e) => e.bg(t.accent))
          .flex().items_center().justify_center()
          .when(Boolean(plan.persist), (e) => e.child(icon("check", t.background, 10))))
        .child(div().text_size(fs.tiny).text_color(t.muted).child("Save to skills.yaml")));
    }

    for (const item of missing) {
      blocks.push(warnRow(`sb-nf-${item.name}`, `Skill /${item.name} not found for ${agentLabel} — the agent may not recognize it.`));
    }

    if (codexNote) blocks.push(codexNote);
    if (!blocks.length) return null;
    return v_flex().gap(6).children(blocks);
  }
}
