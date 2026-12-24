// The small visual parts of the Database mod.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { settings } from "herdr";
import { MOD } from "./state.js";

export const icon = (name) => `mods/${MOD}/icons/${name}.svg`;
export const tint = (color, alpha = "24") => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);
export const CLEAR = "#00000000";
export const zoom = () => Number(settings().zoom) || 1;
export const mono = () => settings().font_family ?? "JetBrains Mono";
export const ico = (name, size, color) => svg(icon(name)).size(size).flex_none().text_color(color);
export const spinner = (t, size = 13) => svg(icon("spinner")).size(size).flex_none().text_color(t.accent).spin(900);

/** The color of an environment. */
export const envColor = (t, env) => ({ production: t.ansi1, test: t.ansi3 }[env] ?? t.ansi2);
export const ENV_LABEL = { dev: "Dev", test: "Test", production: "Production" };

const stop = (e) => e.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

export function iconButton(t, id, name, onClick, { tooltip = "", color = null, size = 26, on = false, disabled = false, busy = false } = {}) {
  return stop(h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded(6).bg(on ? tint(t.accent, "26") : CLEAR).opacity(disabled ? 0.4 : 1)
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.bg(on ? tint(t.accent, "33") : t.hover)))
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .on_click((e, cx) => { cx.stop_propagation(); if (!disabled) onClick(cx, e); })
    .child(busy ? spinner(t, 14) : ico(name, 14, color ?? (on ? t.accent : t.muted))));
}

export function button(t, id, label, onClick, { primary = false, danger = false, symbol = null, disabled = false, busy = false, small = false, tooltip = "" } = {}) {
  const fill = danger ? t.ansi1 : primary ? t.accent : null, fg = fill ? (t.accent_foreground ?? "#ffffff") : t.foreground;
  return stop(h_flex().id(id).h(small ? 24 : 30).px(small ? 8 : 12).gap(6).flex_none().items_center().rounded(7).text_size(small ? 11.5 : 12).font_medium()
    .bg(fill ?? t.raised).border_1().border_color(fill ?? t.border).text_color(fg).opacity(disabled ? 0.45 : 1)
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.bg(fill ? tint(fill, "dd") : t.hover)))
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .on_click((e, cx) => { cx.stop_propagation(); if (!disabled && !busy) onClick(cx, e); })
    .when(busy, (e) => e.child(svg(icon("spinner")).size(12).text_color(fg).spin(900)))
    .when(Boolean(symbol) && !busy, (e) => e.child(svg(icon(symbol)).size(12).text_color(fg)))
    .child(label));
}

export function toggle(t, id, on, onClick) {
  return stop(div().id(id).relative().w(30).h(18).flex_none().rounded(9).cursor_pointer().bg(on ? t.accent : t.input ?? t.border)
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(div().id(`${id}-knob`).absolute().top(2).left(on ? 14 : 2).size(14).rounded(7).bg("#ffffff").shadow_sm().transition("left", { duration: 140, easing: "ease-out" })));
}

export function segmented(t, id, options, value, onPick) {
  return h_flex().id(id).h(28).p(3).gap(2).flex_none().items_center().rounded(7).bg(t.raised).border_1().border_color(t.border)
    .children(options.map((o) => {
      const on = o.value === value;
      return stop(h_flex().id(`${id}-${o.value}`).h_full().px(9).gap(5).items_center().rounded(5).text_size(11.5).text_color(on ? t.foreground : t.muted)
        .when(on, (e) => e.bg(t.background).shadow_sm().font_medium()).when(!on, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)))
        .on_click((_e, cx) => { cx.stop_propagation(); onPick(o.value, cx); })
        .when(Boolean(o.color), (e) => e.child(div().size(7).rounded(4).bg(o.color)))
        .child(o.label));
    }));
}

export function chip(t, id, label, on, onClick, { tooltip = "" } = {}) {
  return stop(h_flex().id(id).h(20).px(7).flex_none().items_center().rounded(10).cursor_pointer().text_size(11).bg(on ? tint(t.accent, "2a") : t.raised)
    .border_1().border_color(on ? tint(t.accent, "99") : t.border).text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label));
}

export const pill = (t, label, color = null) => h_flex().h(18).px(7).flex_none().items_center().rounded(9).text_size(10.5).font_medium().bg(tint(color ?? t.muted, "22")).text_color(color ?? t.muted).child(label);
export const kbd = (t, label) => h_flex().h(17).px(5).flex_none().items_center().rounded(4).bg(t.raised).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(label);

export function field(t, state, { symbol = null, code = false, height = 30, accent = false } = {}) {
  return stop(h_flex().h(height).w_full().min_w(0).px(9).gap(7).items_center().rounded(7).bg(t.background).border_1().border_color(accent ? tint(t.accent, "99") : t.border)
    .when(Boolean(symbol), (e) => e.child(ico(symbol, 13, t.dim)))
    .child(Input.new(state).flex_1().min_w(0).h_full().text_size(12.5).when(code, (e) => e.font_family(mono()))));
}

/** A label above its control. */
export const labeled = (t, label, control, hint = "") => v_flex().w_full().min_w(0).gap(4)
  .child(div().text_size(11.5).text_color(t.muted).child(label)).child(control)
  .when(Boolean(hint), (e) => e.child(div().text_size(11).text_color(t.dim).child(hint)));

export function notice(t, kind, text, action = null) {
  const color = { error: t.ansi1, warn: t.ansi3, ok: t.ansi2 }[kind] ?? t.muted;
  return h_flex().w_full().px(10).py(7).gap(8).items_start().rounded(7).bg(tint(color, "16")).text_size(12)
    .child(div().pt(1).flex_none().child(ico(kind === "ok" ? "check" : kind === "info" ? "info" : "alert", 13, color)))
    .child(div().flex_1().min_w(0).text_color(kind === "info" ? t.muted : t.foreground).child(text)).when(Boolean(action), (e) => e.child(action));
}

export const empty = (t, symbol, title, detail = "", action = null) => v_flex().size_full().items_center().justify_center().gap(8).p(24)
  .child(h_flex().size(46).rounded(23).items_center().justify_center().bg(tint(t.accent, "1a")).child(symbol ? ico(symbol, 20, t.accent) : spinner(t, 20)))
  .child(div().mt(4).text_size(13.5).font_medium().child(title))
  .when(Boolean(detail), (e) => e.child(div().max_w(420).text_size(12).text_color(t.dim).text_center().child(detail)))
  .when(Boolean(action), (e) => e.child(div().mt(6).child(action)));

/** "843 ms", "2.1 s", "3 min 5 s". */
export const duration = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const ago = (time) => { const s = (Date.now() - time) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86_400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86_400)} d ago`; };
