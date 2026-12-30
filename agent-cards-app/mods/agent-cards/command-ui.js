import { openOverlay } from "./resizable-dialog.js";
// The menu of a right-click on a card, and the dialog that edits its saved commands.
// agent-wall, kanban and agent-cards hold the same copy of this file. ./ui.js gives the folder and the icons of the mod.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextareaState } from "gpui-base";
import { agents, closeOverlay, exec, notify, run, shared, setShared } from "herdr";
import { MOD, icon, stop } from "./ui.js";
import { canSend, commands, provider, updateCommands } from "./commands.js";
import { canReply, sendCommand } from "./reply.js";

const KEY = "agent-wall.commands"; // one list for the 3 mods
const MAX_ROWS = 14; // more commands scroll
const list = (id) => commands(shared(KEY), id);

export function openCommands(a, at, actions, prefix) {
  const id = provider(a);
  const rows = Math.min(MAX_ROWS, actions.length + list(id).menu.length);
  openOverlay({ mod: MOD, kind: "popup", at, width: 280, height: rows * 32 + 62,
    props: { part: "commands", actions, prefix, address: a.address, id, label: a.program?.name || id, disabled: !canReply(a), demo: Boolean(a.demo) } });
}

function available(p) {
  if (p.disabled) return false;
  if (p.demo) return true;
  // Only the wall keeps the list of open pickers fresh. The other mods find a picker when they send (sendCommand).
  return canSend(p, agents(), MOD === "agent-wall" ? shared("agent-wall.pickers") ?? [] : []);
}

export function commandMenu(t, view) {
  const p = view.props, { menu, labels } = list(p.id);
  const actions = p.actions;
  const enabled = available(p) && !view.busy;
  const close = () => closeOverlay(p.overlay);
  const send = (command, cx) => {
    if (p.demo || view.busy || !available(p)) return;
    const a = agents().find((x) => x.address === p.address);
    view.busy = true;
    cx.notify();
    cx.spawn(async () => {
      const error = await sendCommand(exec, a, command);
      if (error) notify({ title: "Agent command", body: error, level: "error" });
      close();
    });
  };
  const row = (id, symbol, label, active, action) => h_flex().id(id).w_full().h(32).flex_none().px(10).gap(9)
    .items_center().rounded(6).text_size(13).text_color(t.foreground)
    .when(active, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => action(cx)))
    .when(!active, (e) => e.opacity(0.5))
    .child(svg(icon(symbol)).size(15).flex_none().text_color(t.muted))
    .child(div().flex_1().min_w(0).truncate().child(label));
  return v_flex().w_full().p(5).gap(4)
    .when(actions.length > 0, (e) => e.child(v_flex().w_full().children(actions.map(({ id, icon, label }) =>
      row("aw-action-" + id, icon, label, !view.busy, () => {
        close();
        run(MOD + "." + p.prefix + id);
      })))))
    .when(actions.length > 0 && menu.length > 0, (e) => e.child(div().h(1).bg(t.border)))
    .when(menu.length > 0, (e) => e.child(div().id("aw-command-list").w_full().h(32 * Math.min(MAX_ROWS - actions.length, menu.length)).overflow_y_scrollbar()
      .child(v_flex().w_full().children(menu.map((cmd, i) =>
        row("aw-command-" + i, "send", labels.get(cmd), enabled, (cx) => send(cmd, cx)).tooltip(cmd))))))
    .when(actions.length + menu.length > 0, (e) => e.child(div().h(1).bg(t.border)))
    .child(row("aw-configure", "settings", view.busy ? "Sending…" : "Configure commands…", !view.busy, () => {
      close();
      openOverlay({ mod: MOD, kind: "dialog", width: 490, height: p.id ? 420 : 280,
        props: { part: "configure", id: p.id, label: p.label } });
    }));
}

export function initCommands(view) {
  const { global, local } = list(view.props.id);
  view.globalCommands = TextareaState.new({ value: global.join("\n"), placeholder: "No global commands" });
  view.localCommands = TextareaState.new({ value: local.join("\n"), placeholder: "No provider commands" });
}

export function commandDialog(t, view) {
  const p = view.props;
  const close = () => closeOverlay(p.overlay);
  const save = () => {
    setShared(KEY, updateCommands(shared(KEY), p.id, view.globalCommands.value(), view.localCommands.value()));
    close();
  };
  const field = (label, state) => v_flex().w_full().gap(6).child(label)
    .child(div().w_full().h(100).p(8).rounded(7).border_1().border_color(t.input ?? t.border).bg(t.background)
      .on_mouse_down("left", stop).child(Textarea.new(state).size_full().text_color(t.foreground)));
  const button = (label, action, primary) => h_flex().id("aw-" + label).h(30).px(14).items_center().rounded(7)
    .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
    .cursor_pointer().hover((s) => s.opacity(0.85)).on_click(action).child(label);
  return v_flex().w_full().p(20).gap(12).text_size(13).text_color(t.foreground)
    .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); close(); } })
    .child(div().text_size(18).font_medium().child("Agent commands"))
    .child(div().text_color(t.muted).child("One per line. Add an optional menu name, e.g. [Exit agent] /exit"))
    .child(field("All providers", view.globalCommands))
    .when(Boolean(p.id), (e) => e.child(field(p.label + " only", view.localCommands)))
    .child(h_flex().w_full().justify_end().gap(8).child(button("Cancel", close, false)).child(button("Save", save, true)));
}
