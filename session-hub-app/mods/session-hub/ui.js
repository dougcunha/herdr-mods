// The visual parts of the dialog.

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { MOD } from "./settings.js";

const icon = (name) => `mods/${MOD}/${name}.svg`;
export const tint = (color, alpha) => (/^#[0-9a-f]{6}$/i.test(color ?? "") ? color + alpha : color);
const press = (e, onClick) => e.cursor_pointer()
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); });

export const baseName = (path) => String(path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

/** 950, "12k", "1.2M". */
export function count(n) {
  const v = Number(n) || 0;
  return v < 1000 ? String(v) : v < 1e6 ? `${Math.round(v / 1000)}k` : `${(v / 1e6).toFixed(1)}M`;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function ago(time) {
  const s = Math.max(0, (Date.now() - time) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function section(t, title, body) {
  return v_flex().flex_none().gap(8).p(12).rounded(10).bg(t.surface).border_1().border_color(t.border)
    .child(div().text_size(12).font_medium().child(title)).child(body);
}

/** A row with a label at its left. */
export function field(t, label, control) {
  return h_flex().gap(10).items_start()
    .child(div().w(68).flex_none().pt(4).text_size(11.5).text_color(t.muted).child(label))
    .child(div().flex_1().min_w(0).child(control));
}

export const input = (t, control) => h_flex().h(28).px(9).items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
  .child(control.flex_1().h_full().text_size(12));

/** A choice. program: an agent of knownAgents(), for its icon. */
export function chip(t, id, label, on, onClick, { symbol = null, program = null, disabled = false, tooltip = "" } = {}) {
  const fg = on ? t.foreground : t.muted;
  return h_flex().id(id).h(25).px(9).gap(6).flex_none().items_center().rounded(7).text_size(11.5)
    .bg(on ? tint(t.accent, "26") : t.background).border_1().border_color(on ? t.accent : t.border).text_color(fg)
    .opacity(disabled ? 0.45 : 1)
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .when(!disabled, (e) => press(e, onClick).hover((s) => s.text_color(t.foreground)))
    .when(Boolean(symbol), (e) => e.child(svg(icon(symbol)).size(12).flex_none().text_color(on ? t.accent : t.dim)))
    .when(Boolean(program?.icon), (e) => e.child(program.tint ? svg(program.icon).size(12).flex_none().text_color(fg) : image(program.icon).size(12).flex_none()))
    .child(div().max_w(180).truncate().child(label));
}

export function iconButton(t, id, name, onClick, { tooltip = "", size = 28, color = t.muted } = {}) {
  return press(h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded(7).hover((s) => s.bg(t.hover)).tooltip(tooltip), onClick)
    .child(svg(icon(name)).size(16).text_color(color));
}

export function button(t, id, label, onClick, { primary = false, symbol = null, disabled = false } = {}) {
  const fg = primary ? t.accent_foreground ?? "#ffffff" : t.foreground;
  return h_flex().id(id).h(32).px(13).gap(7).flex_none().items_center().rounded(7).text_size(12).font_medium()
    .bg(primary ? t.accent : t.raised).border_1().border_color(primary ? t.accent : t.border).text_color(fg)
    .opacity(disabled ? 0.45 : 1)
    .when(!disabled, (e) => press(e, onClick).hover((s) => (primary ? s.opacity(0.88) : s.bg(t.hover))))
    .when(Boolean(symbol), (e) => e.child(svg(icon(symbol)).size(11).text_color(fg)))
    .child(div().max_w(210).truncate().child(label));
}

/** A warning with an action. */
export function notice(t, text, action) {
  return h_flex().gap(8).items_center().px(10).py(6).rounded(7).bg(tint(t.blocked, "18"))
    .child(svg(icon("alert")).size(13).flex_none().text_color(t.blocked))
    .child(div().flex_1().min_w(0).text_size(11.5).child(text)).child(action);
}
