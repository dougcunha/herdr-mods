// Visual pieces of Agent Wall: icon buttons, chips, a segmented control and the search box.
import { div, svg } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { run, settings } from "herdr";

export const MOD = "agent-wall"; // folder name under ~/.config/herdr-app/mods
export const icon = (name) => `mods/${MOD}/${name}.svg`;

/** A translucent version of a theme color. Non-hex colors pass through. */
export const tint = (color, alpha = "24") => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);
export const mono = () => settings().font_family ?? "JetBrains Mono";
/** Keeps a press on a control from dragging the window. */
export const stop = (_e, cx) => cx.stop_propagation();
/** The color of a machine chip: one hue that no agent status uses. */
export const remoteColor = (t) => t.ansi5 || t.accent;

/** A square button that holds an icon. */
export function iconButton(t, id, name, onClick, { active = false, color, tooltip = "", size = 28, glyph = 15 } = {}) {
  return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(8).cursor_pointer()
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .when(active, (e) => e.bg(tint(t.accent, "26")))
    .hover((s) => s.bg(active ? tint(t.accent, "40") : t.hover))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(svg(icon(name)).size(glyph).text_color(color || (active ? t.accent : t.muted)));
}

/** The button in the title row of a terminal dialog that sends Esc to the terminal, while the key itself closes the dialog. The same as in kanban. */
export function escButton(t, id, terminal, label, tooltip) {
  return div().id(id).h(24).px(9).flex_none().flex().items_center().rounded(7).border_1().border_color(t.border).cursor_pointer()
    .text_size(11).font_medium().text_color(t.muted).tooltip(tooltip).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.send_key", { keys: "escape", terminal }); })
    .child(label);
}

/** A toggle with an icon, a name and a count. `alert`: a red dot. */
export function chip(t, id, { label, symbol, count, on, tooltip, alert = false }, onClick) {
  return h_flex().id(id).h(28).px(11).gap(7).flex_none().items_center().rounded(14).text_size(12).cursor_pointer()
    .border_1().border_color(on ? tint(t.accent, "66") : t.border).text_color(on ? t.foreground : t.dim)
    .when(on, (e) => e.bg(tint(t.accent, "1c")))
    .hover((s) => s.bg(on ? tint(t.accent, "30") : t.hover))
    .tooltip(tooltip).on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .child(svg(icon(symbol)).size(12).flex_none().text_color(on ? t.accent : t.dim))
    .child(label)
    .child(div().h(16).px(6).rounded(8).flex().items_center().text_size(10).font_medium().bg(tint(t.foreground, "14")).child(String(count)))
    .when(alert, (e) => e.child(div().size(6).rounded(3).flex_none().bg(t.blocked)));
}

/** A pill-shaped switch. Items: { id, label, active, tooltip, onClick }. */
export function segmented(t, items) {
  return h_flex().h(30).flex_none().p(3).gap(2).items_center().rounded(10)
    .bg(tint(t.foreground, "0f")).border_1().border_color(t.border)
    .children(items.map((it) => h_flex().id(it.id).h(22).px(9).items_center().rounded(7).text_size(12).cursor_pointer()
      .tooltip(it.tooltip)
      .when(it.active, (e) => e.bg(t.raised).border_1().border_color(t.border).text_color(t.foreground))
      .when(!it.active, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", stop).on_click((_e, cx) => it.onClick(cx))
      .child(it.label)));
}

/** A filter box with a magnifier and a clear button. */
export function searchBox(t, id, state, onClear) {
  return h_flex().id(id).h(30).w(200).flex_none().px(10).gap(8).items_center().rounded(10)
    .bg(tint(t.foreground, "0f")).border_1().border_color(t.border).cursor_text().on_mouse_down("left", stop)
    .child(svg(icon("search")).size(14).flex_none().text_color(t.dim))
    .child(Input.new(state).h_full().flex_1().min_w(0).text_size(12).text_color(t.foreground))
    .when(state.value().length > 0, (e) => e.child(iconButton(t, `${id}-clear`, "close", onClear, { size: 18, glyph: 11 })));
}

/** The machine of an agent on another computer. */
export function machineChip(t, id, machine, scale = 1) {
  const color = remoteColor(t);
  return h_flex().id(id).h(18 * scale).px(7).gap(4).flex_none().max_w(140).items_center().rounded(6).text_size(10.5 * scale).font_medium()
    .bg(tint(color, "26")).border_1().border_color(tint(color, "66")).text_color(color).tooltip(`Runs on ${machine}`)
    .child(svg(icon("server")).size(11).flex_none()).child(div().truncate().child(machine));
}
