// The "plugin-list" setting: the plugins of a mod that has a local Node helper (see fields.js).
// Nothing of a new plugin runs before the person reads what it is and clicks Install.

import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { notify, pickFolder } from "herdr";
import { createHelper } from "./helper-client.js";
import { ico, keepFocus, spinner, textButton, tint, toggle } from "./ui.js";

const helpers = new Map(), states = new Map(); // of all copies of the dialog

const helperOf = (f) => { if (!helpers.has(f.helper.data)) helpers.set(f.helper.data, createHelper(f.helper)); return helpers.get(f.helper.data); };
/** { list, busy: what works now, error, staged: the plugin that waits for the answer of the person } */
const stateOf = (id) => { if (!states.has(id)) states.set(id, { list: null, busy: null, error: null, staged: null }); return states.get(id); };

function work(id, f, what, cx, fn) {
  const s = stateOf(id);
  if (s.busy) return;
  s.busy = what; s.error = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const rpc = (method, params) => helperOf(f).rpc(cx, method, params);
    try { await fn(rpc, s); s.list = await rpc("plugins.list"); } catch (e) { s.error = e.message; }
    s.busy = null;
    cx.notify();
  });
}
/** Reads the list. The hub calls it when the person opens the section: this can start the helper. */
export const loadPlugins = (_view, id, f, cx) => work(id, f, "list", cx, async () => {});

export function renderPlugins(t, view, id, f) {
  const s = stateOf(id), input = view.inputs.get(id), box = v_flex().w_full().gap(6);
  const inspect = (source, cx) => work(id, f, "read", cx, async (rpc, st) => { if (st.staged) await rpc("plugins.discard", { token: st.staged.token }); st.staged = null; st.staged = await rpc("plugins.inspect", { source }); });
  if (s.error) box.child(h_flex().w_full().px(8).py(6).gap(8).items_start().rounded(6).bg(tint(t.ansi1, "16")).text_size(12).child(ico("alert", 13, t.ansi1)).child(div().flex_1().min_w(0).child(s.error)));
  if (!s.list) return box.child(s.busy ? h_flex().gap(8).items_center().text_size(12).text_color(t.dim).child(spinner(13, t.accent)).child("Reading the list…") : h_flex().child(textButton(t, `${id}-load`, "Show the list", (cx) => loadPlugins(view, id, f, cx), { icon: "refresh" })));

  box.children(s.list.map((p) => h_flex().w_full().min_h(40).px(9).py(5).gap(9).items_center().rounded(6).bg(t.popover).border_1().border_color(p.problem ? tint(t.ansi1, "88") : t.border)
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(h_flex().gap(7).items_center().child(div().text_size(12.5).font_medium().child(p.name)).child(div().text_size(11).text_color(t.dim).child(p.builtIn ? "Included" : p.version)))
      .when(Boolean(p.problem || p.description || p.source), (e) => e.child(div().truncate().text_size(11).text_color(p.problem ? t.ansi1 : t.dim).child(p.problem || [p.description, p.source].filter(Boolean).join(" · ")))))
    .when(!p.builtIn, (e) => e.child(textButton(t, `${id}-up-${p.id}`, "Update", (cx) => inspect(p.source, cx), { tooltip: "Reads the source again and shows it first" }))
      .child(textButton(t, `${id}-rm-${p.id}`, "Remove", (cx) => work(id, f, "remove", cx, (rpc) => rpc("plugins.remove", { id: p.id })), { tone: "danger" })))
    .child(toggle(t, `${id}-on-${p.id}`, p.enabled, (cx) => work(id, f, "switch", cx, (rpc) => rpc("plugins.enable", { id: p.id, enabled: !p.enabled }))))));

  if (s.staged) {
    const p = s.staged, packages = Object.entries(p.packages);
    const line = (label, text) => h_flex().w_full().gap(8).items_start().text_size(12).child(div().w(80).flex_none().text_color(t.dim).child(label)).child(div().flex_1().min_w(0).child(text));
    box.child(v_flex().w_full().p(10).gap(6).rounded(7).bg(tint(t.ansi3, "12")).border_1().border_color(tint(t.ansi3, "66"))
      .child(div().text_size(12.5).font_medium().child(`${p.installed ? "Update" : "Install"} ${p.name} ${p.version}?`))
      .when(Boolean(p.description), (e) => e.child(div().text_size(12).text_color(t.muted).child(p.description)))
      .child(line("Source", p.source)).when(Boolean(p.commit), (e) => e.child(line("Commit", p.commit.slice(0, 12)))).child(line("Packages", packages.length ? packages.map(([n, v]) => `${n} ${v}`).join(", ") : "None"))
      .child(div().text_size(11.5).text_color(t.muted).child("A plugin is a program: it runs with your account and it gets the password of its connections. Install it only when you trust the source. A new plugin starts turned off."))
      .child(h_flex().gap(6).child(textButton(t, `${id}-yes`, p.installed ? "Update" : "Install", (cx) => work(id, f, "install", cx, async (rpc, st) => { st.staged = null; await rpc("plugins.install", { token: p.token }); notify({ title: `${p.name} is installed`, level: "success", timeout: 3000 }); }), { tone: "primary", busy: s.busy === "install" }))
        .child(textButton(t, `${id}-no`, "Cancel", (cx) => work(id, f, "discard", cx, async (rpc, st) => { st.staged = null; await rpc("plugins.discard", { token: p.token }); })))));
  }
  const add = (cx) => { const source = String(input?.value() ?? "").trim(); if (source) inspect(source, cx); };
  return box.child(h_flex().w_full().pt(2).gap(6).items_center()
    .child(input ? h_flex().flex_1().min_w(0).h(30).px(10).items_center().rounded(7).bg(t.popover).border_1().border_color(t.input).cursor_text().on_mouse_down("left", keepFocus).child(Input.new(input).h_full().flex_1().min_w(0).text_size(12)) : div().flex_1())
    .child(textButton(t, `${id}-pick`, "Folder…", (cx) => cx.spawn(async (cx) => { const dir = await pickFolder({ prompt: "Use this plugin" }).catch(() => null); if (dir) { input?.set_value(dir); cx.notify(); } }), { icon: "folder" }))
    .child(textButton(t, `${id}-add`, "Add…", add, { tone: "primary", icon: "plus", busy: Boolean(s.busy) && s.busy !== "list" })));
}
