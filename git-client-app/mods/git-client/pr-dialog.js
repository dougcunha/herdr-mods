// The new pull request, opened with props { role: "pr", action, ctx } by a branch dropped on another one in the
// graph (action: prBetween's answer). The person types the title and the description, or a model writes them.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, theme, notify, shared, setShared } from "herdr";
import { describeError } from "./errors.js";
import { perform, openErrorDialog } from "./act.js";
import { PR_AI_KEY, prAiSettings, generatePr, readPrTemplate } from "./ai.js";
import { icon } from "./menu.js";
import { segment } from "./ui.js";

const PROVIDERS = [["auto", "Auto"], ["claude", "Claude Code"], ["codex", "Codex"]];

export class PrDialog {
  init(cx) {
    const { action } = props();
    this.title = InputState.new({ placeholder: "Title" });
    this.body = TextareaState.new({ placeholder: "Description (Markdown)", rows: 12 });
    this.model = InputState.new({ value: prAiSettings().model, placeholder: "haiku / gpt-6-luna" });
    this.focused = null;
    for (const name of ["title", "body", "model"]) {
      this[name].on("focus", (_e, cx) => { this.focused = name; cx.notify(); });
      this[name].on("blur", (_e, cx) => { if (this.focused === name) this.focused = null; cx.notify(); });
    }
    this.title.on("change", (_e, cx) => cx.notify());
    this.model.on("change", () => this.saveAi({ model: this.model.value().trim() }));
    this.draft = false;
    this.push = action.push;
    this.handle = cx.focus_handle();
    this.title.focus();
    cx.timer.after(600, () => { if (!this.focused) this.title.focus(); });
    if (prAiSettings().auto) this.generate(cx);
    else cx.spawn(async (cx) => {
      const template = await readPrTemplate(this.where()).catch(() => "");
      if (template && !this.body.value()) this.body.set_value(template);
      cx.notify();
    });
  }

  where() { const { action, ctx } = props(); return { root: ctx.root, on: ctx.on ?? null, range: action.range }; }

  saveAi(patch) {
    const old = shared(PR_AI_KEY);
    setShared(PR_AI_KEY, { ...(old && typeof old === "object" ? old : {}), ...patch });
  }

  generate(cx) {
    if (this.generating || this.busy) return;
    const title = this.title.value(), body = this.body.value();
    this.generating = true; this.error = this.note = null;
    cx.spawn(async (cx) => {
      try {
        const pr = await generatePr(this.where());
        // Text typed while the model worked stays.
        if (this.title.value() !== title || this.body.value() !== body) this.note = "Your text changed while the AI wrote, so it was kept. Generate again to replace it.";
        else { this.title.set_value(pr.title); this.body.set_value(pr.body); }
      } catch (e) {
        this.error = describeError({ type: "aiPr" }, String(e?.message ?? e));
      }
      this.generating = false; cx.notify();
    });
    cx.notify();
  }

  // Pushes the branch when its remote lacks commits. After a success, a second try does not push again.
  async pushFirst() {
    if (!this.push) return true;
    const { name, remote, upstream } = this.push;
    const done = await perform({ type: "push", name }, { remote, upstream }, props().ctx, { toast: false, quiet: true });
    if (done.ok) this.push = null;
    else this.error = done.error;
    return done.ok;
  }

  run(cx, work) {
    if (this.busy || this.generating) return;
    this.busy = true; this.error = this.note = null;
    cx.spawn(async (cx) => {
      if (await this.pushFirst()) await work(cx);
      this.busy = false; cx.notify();
    });
    cx.notify();
  }

  create(cx) {
    const title = this.title.value().trim();
    if (!title || this.created) return;
    this.run(cx, async () => {
      const { action, ctx } = props();
      const done = await perform({ ...action, type: "prCreate" }, { title, body: this.body.value().trim(), draft: this.draft }, ctx, { toast: false, quiet: true });
      if (done.ok) { this.created = done.url; this.handle.focus(); } else this.error = done.error;
    });
  }

  openWeb(cx) {
    this.run(cx, async (cx) => { cx.open_url(props().action.url); closeOverlay(props().overlay); });
  }

  button(id, text, primary, enabled, action, t, glyph = null) {
    return h_flex().id(id).h(32).px(14).gap(7).flex_none().items_center().rounded(8).border_1()
      .border_color(primary && enabled ? t.solid : t.input).bg(primary && enabled ? t.solid : t.raised)
      .text_color(!enabled ? t.dim : primary ? t.solid_foreground : t.foreground).text_size(12.5)
      .when(enabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_click((_e, cx) => { if (enabled) action(cx); })
      .when(Boolean(glyph), (e) => e.child(svg(icon(glyph)).size(13).flex_none().text_color(enabled ? t.accent : t.dim)))
      .child(text);
  }

  renderCreated(t) {
    const url = this.created, number = /\/pull\/(\d+)/.exec(url)?.[1];
    return [
      v_flex().flex_1().min_h(0).items_center().justify_center().gap(10)
        .child(svg(icon("pr")).size(28).text_color(t.ansi2))
        .child(div().text_size(15).font_bold().child(number ? `Pull request #${number} created` : "Pull request created"))
        .child(div().max_w_full().truncate().text_color(t.muted).child(url)),
      h_flex().flex_none().gap(8).justify_end()
        .child(this.button("gpr-copy", "Copy link", false, true, (cx) => { cx.write_to_clipboard(url); notify({ title: "Copied", body: url, level: "success", timeout: 2000 }); }, t))
        .child(this.button("gpr-close", "Close", false, true, () => closeOverlay(props().overlay), t))
        .child(this.button("gpr-open", "Open in browser", true, true, (cx) => { cx.open_url(url); closeOverlay(props().overlay); }, t)),
    ];
  }

  renderForm(t) {
    const { action } = props(), ai = prAiSettings(), idle = !this.busy && !this.generating;
    const border = (name) => (this.focused === name ? t.accent : t.input);
    const label = (text) => div().flex_none().text_size(11.5).text_color(t.dim).child(text);
    return [
      h_flex().flex_none().gap(8).items_center()
        .child(label("AI"))
        .child(h_flex().flex_none().h(28).p(2).gap(2).rounded(6).border_1().border_color(t.border)
          .children(PROVIDERS.map(([id, name]) => segment(t, `gpr-ai-${id}`, ai.provider === id, true)
            // A model name belongs to one program.
            .on_click((_e, cx) => { if (ai.provider !== id) { this.saveAi({ provider: id, model: "" }); this.model.set_value(""); cx.notify(); } }).child(name))))
        .child(Input.new(this.model).h(28).flex_1().min_w(0).px(8).rounded(6).border_1().border_color(border("model")).bg(t.background).text_size(12).text_color(t.foreground))
        .child(this.button("gpr-generate", this.generating ? "Writing…" : "Generate", false, idle, (cx) => this.generate(cx), t, "sparkles")),
      Input.new(this.title).h(36).flex_none().px(10).rounded(9).border_1().border_color(border("title")).bg(t.background).text_size(12.8).text_color(t.foreground),
      div().id("gpr-body").flex_1().min_h(120).px(10).py(8).rounded(9).border_1().border_color(border("body")).bg(t.background).cursor_text()
        .child(Textarea.new(this.body).w_full().h_full().text_size(12.5).text_color(t.foreground)),
      h_flex().id("gpr-draft").flex_none().gap(9).items_center().cursor_pointer()
        .on_click((_e, cx) => { if (!this.busy) { this.draft = !this.draft; cx.notify(); } })
        .child(div().size(15).flex_none().rounded(4).border_1().border_color(this.draft ? t.accent : t.input).when(this.draft, (e) => e.bg(t.accent)).flex().items_center().justify_center()
          .when(this.draft, (e) => e.child(svg(icon("check")).size(11).text_color(t.accent_foreground))))
        .child("Create as draft"),
      ...(this.push ? [div().flex_none().text_size(11.5).text_color(t.ansi3).child(`${this.push.name} has commits that are not on ${this.push.remote}. They are pushed first.`)] : []),
      ...(this.note ? [div().flex_none().text_size(11.5).text_color(t.ansi3).child(this.note)] : []),
      ...(this.error ? [v_flex().flex_none().p(10).gap(4).rounded(8).bg(t.ansi1 + "14").border_1().border_color(t.ansi1 + "44")
        .child(div().w_full().min_w(0).text_size(12).text_color(t.ansi1).child(this.error.summary))
        .when(Boolean(this.error.hint), (e) => e.child(div().w_full().min_w(0).text_size(11.5).text_color(t.muted).child(this.error.hint)))
        .when(Boolean(this.error.detail), (e) => e.child(div().id("gpr-more").text_size(11.5).text_color(t.accent).cursor_pointer()
          .on_click(() => openErrorDialog(this.error, props().ctx)).child("Full output…")))] : []),
      h_flex().flex_none().gap(8)
        .child(this.button("gpr-web", "Open on GitHub", false, idle, (cx) => this.openWeb(cx), t))
        .child(div().flex_1())
        .child(this.button("gpr-cancel", "Cancel", false, true, () => closeOverlay(props().overlay), t))
        .child(this.button("gpr-create", this.busy ? "Working…" : this.push ? "Push and create" : "Create pull request", true,
          idle && Boolean(this.title.value().trim()), (cx) => this.create(cx), t)),
    ];
  }

  render() {
    const t = theme(), { action } = props();
    return v_flex().id("git-client-pr").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "enter" && (e.modifiers?.control || e.modifiers?.platform)) this.create(cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().flex_none().items_center().child(div().flex_1().text_size(15).font_bold().child("New pull request")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(h_flex().flex_none().gap(6).items_center().text_color(t.muted)
        .child(svg(icon("pr")).size(13).flex_none().text_color(t.accent))
        .child(div().min_w(0).truncate().child(`${action.headOwner ? `${action.headOwner}:` : ""}${action.head} → ${action.base}`))
        .child(div().flex_none().text_color(t.dim).child(action.repo)))
      .children(this.created ? this.renderCreated(t) : this.renderForm(t));
  }
}
