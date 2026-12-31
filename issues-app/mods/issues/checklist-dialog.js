// The Jira checklist on its own: check and fill the fields of an issue, or run an issue action.
// Other mods open it with props { dialog: "checklist", from, site, key, repo: { main, on } | null }.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, panes, props, shared, spaces, theme } from "herdr";
import { JiraChecklist } from "./jira-checklist.js";
import { loadIssuePage } from "./actions-menu.js";
import { getRun, issueRunKey } from "./actions-store.js";
import { adfToMarkdown } from "./adf.js";
import { button, fs, iconButton, openActionsMenu, openUrl } from "./links.js";
import { loadingRow } from "./loading.js";
import { CHANGED } from "./transition.js";
import { matchSpace, slimActionIssue } from "./checklist-model.js";

export class ChecklistDialog extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.p = p;
    this.url = `https://${p.site}/browse/${p.key}`;
    this.title = "";
    this.error = "";
    this.issue = null;
    this.checklist = null;
    this.menuAt = null;
    this.seen = this.signature();
    this.handle = cx.focus_handle();
    cx.timer.after(40, () => { try { this.handle.focus(); } catch { /* the pointer still works */ } });
    this.load(cx);
  }

  // Changes when a field is saved or when an issue action of this issue starts or ends.
  signature() {
    const run = getRun(issueRunKey(this.p.site, "", this.p.key));
    const changed = shared(CHANGED);
    return JSON.stringify([run?.status ?? null, run?.endedAt ?? null, changed?.key === this.p.key ? changed.at : null]);
  }

  space() {
    const repo = this.p.repo;
    return repo?.main ? matchSpace(spaces() ?? [], panes() ?? [], repo.main, repo.on ?? null) : null;
  }

  load(cx) {
    cx.spawn(async (cx) => {
      try {
        const p = this.p;
        const page = await loadIssuePage({ site: p.site, key: p.key });
        const { issue, slimPage } = slimActionIssue(p.site, p.key, page, adfToMarkdown);
        this.title = issue.fields.summary;
        this.issue = issue;
        const space = this.space();
        this.checklist = new JiraChecklist({
          site: p.site, key: p.key, url: this.url,
          actionContext: {
            repo: p.repo ?? null,
            cwd: p.repo?.main ?? null,
            space: space ? { id: space.id, name: space.name, folder: space.folder, machine: space.machine ?? null, branch: space.branch ?? null, tabs: (space.tabs ?? []).map((t) => ({ id: t.id })) } : null,
            issue, page: slimPage,
          },
        }, { standalone: true });
        this.checklist.load(cx);
      } catch (e) {
        this.error = `Could not load ${this.p.key}: ${e?.message ?? e}`;
      }
      cx.notify();
    });
  }

  actions() {
    const p = this.p;
    openActionsMenu("issues", {
      from: p.from, site: p.site, key: p.key, issue: this.issue, isGh: false, fixedFolder: true,
      spaceId: this.space()?.id ?? null, repoMain: p.repo?.main ?? null, repoOn: p.repo?.on ?? null,
    }, this.menuAt ?? "pointer");
  }

  render(rcx) {
    const t = theme();
    const now = this.signature();
    if (now !== this.seen && this.checklist) {
      this.seen = now;
      rcx.timer.after(0, (cx) => this.checklist.load(cx));
    }
    return v_flex().id("checklist-dialog").track_focus(this.handle).size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(fs.body)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (!this.checklist?.closeOpen(cx)) closeOverlay(this.p.overlay);
        cx.stop_propagation();
      })
      .child(h_flex().flex_none().px(12).py(8).gap(8).items_center().border_b_1().border_color(t.border)
        .child(div().flex_none().font_medium().child(this.p.key))
        .child(div().flex_1().min_w(0).truncate().text_size(fs.meta).text_color(t.muted).child(this.title))
        .child(button(t, "cl-actions", "Actions…", () => this.actions(), { icon: "zap", disabled: !this.issue, tooltip: "Run an issue action, such as Refinement or Release notes" })
          .on_mouse_down("left", (event, cx) => { this.menuAt = event.position; cx.stop_propagation(); }))
        .child(button(t, "cl-open", "Jira ↗", () => openUrl(this.url), { kind: "link" }))
        .child(iconButton(t, "cl-close", "x", () => closeOverlay(this.p.overlay), { tooltip: "Close" })))
      .child(v_flex().id("cl-body").flex_1().min_h(0).p(12).gap(8).overflow_y_scrollbar()
        .when(Boolean(this.error), (e) => e.child(div().text_color(t.ansi1).child(this.error)))
        .when(!this.error && !this.checklist, (e) => e.child(loadingRow(t, "issues", `Loading ${this.p.key}…`)))
        .when(Boolean(this.checklist), (e) => e.child(this.checklist.render(t))));
  }
}
