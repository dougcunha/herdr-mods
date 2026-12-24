// Small controls of the PowerMods dialog: a switch, a segmented control, a stepper, buttons, pills, icon tiles,
// a search field and key caps.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { glyph } from "./icons.js";

/** A color with an alpha suffix (`"#rrggbb" + "aa"`). Other colors pass through. */
export const tint = (color, alpha = "24") => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);

/** An icon of icons/ in a color. */
export const ico = (name, size, color) => svg(glyph(name)).size(size).flex_none().text_color(color);

/** A ring that turns while something runs. */
export const spinner = (size, color) => ico("spinner", size, color).spin(900);

/** A 34×18 switch. */
export function toggle(t, id, on, onClick) {
  return div().id(id).flex_none().w(34).h(18).rounded(9).p(2).cursor_pointer()
    .bg(on ? t.accent : t.input)
    .on_click((_e, cx) => onClick(cx))
    .child(h_flex().size_full().when(on, (el) => el.justify_end())
      .child(div().size(14).rounded(7).bg(on ? t.accent_foreground : t.muted)));
}

/** A row of options; the chosen one is lit. `options`: [{ value, label, icon?, count? }]. */
export function segmented(t, id, options, value, onPick) {
  return h_flex().flex_none().max_w("100%").flex_wrap().p(3).gap(2).rounded(8).bg(t.background).border_1().border_color(t.border)
    .children(options.map((o, i) => {
      const on = o.value === value;
      return h_flex().id(`${id}-${i}`).h(24).px(10).gap(6).items_center().rounded(6).cursor_pointer().text_size(12)
        .bg(on ? tint(t.accent, "2e") : t.background).text_color(on ? t.accent : t.muted)
        .when(on, (el) => el.font_medium())
        .hover((st) => st.bg(on ? tint(t.accent, "40") : t.hover))
        .on_click((_e, cx) => onPick(o.value, cx))
        .when(Boolean(o.icon), (el) => el.child(ico(o.icon, 13, on ? t.accent : t.muted)))
        .child(String(o.label ?? o.value))
        .when(o.count != null, (el) => el.child(div().text_size(11).text_color(on ? t.accent : t.dim).child(String(o.count))));
    }));
}

/** − value + */
export function stepper(t, id, label, onDown, onUp) {
  const button = (key, text, fn) => div().id(`${id}-${key}`).size(24).rounded(6).flex().items_center().justify_center()
    .cursor_pointer().border_1().border_color(t.border).text_color(t.muted)
    .hover((st) => st.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => fn(cx))
    .child(text);
  return h_flex().flex_none().gap(6).items_center()
    .child(button("down", "−", onDown))
    .child(div().min_w(44).flex().justify_center().text_size(12.5).child(label))
    .child(button("up", "+", onUp));
}

/**
 * A 28 px button. `tone`: "primary", "danger", "solid" (a filled accent button), "solid-danger" or none.
 * `icon`: a name of icons/. `busy`: a spinner in place of the icon, and no click.
 */
export function textButton(t, id, label, onClick, { tone = "", icon = "", busy = false, tooltip = "", full = false } = {}) {
  const danger = tone.endsWith("danger"), solid = tone.startsWith("solid");
  const color = danger ? t.blocked : tone ? t.accent : t.foreground;
  const text = solid ? (danger ? t.background : t.accent_foreground) : color;
  return h_flex().id(id).h(28).px(11).gap(7).flex_none().items_center().justify_center().rounded(7).text_size(12)
    .border_1().border_color(tone ? tint(color, solid ? "ff" : "66") : t.border).text_color(text)
    .bg(solid ? color : tone ? tint(color, "1a") : t.popover)
    .when(full, (el) => el.w_full())
    .when(solid, (el) => el.font_medium())
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .when(busy, (el) => el.opacity(0.7))
    .when(!busy, (el) => el.cursor_pointer().hover((st) => (solid ? st.opacity(0.88) : st.bg(tone ? tint(color, "33") : t.hover)))
      .on_click((_e, cx) => onClick(cx)))
    .when(busy, (el) => el.child(spinner(13, text)))
    .when(!busy && Boolean(icon), (el) => el.child(ico(icon, 13, tone ? text : t.muted)))
    .child(label);
}

/** A square button with an icon only. */
export function iconButton(t, id, icon, tooltip, onClick, { size = 28, busy = false, color = t.muted } = {}) {
  return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(7).cursor_pointer()
    .hover((st) => st.bg(t.hover)).tooltip(tooltip)
    .on_click((_e, cx) => onClick(cx))
    .child(busy ? spinner(14, color) : ico(icon, 14, color));
}

/** A small label in a color. */
export function pill(label, color, icon = "") {
  return h_flex().h(19).px(7).gap(4).flex_none().items_center().rounded(6).text_size(10.5).font_medium()
    .bg(tint(color, "22")).text_color(color)
    .when(Boolean(icon), (el) => el.child(ico(icon, 11, color)))
    .child(label);
}

/** A rounded square with the icon of a mod. `path`: a path below the Herdr home. */
export function iconTile(path, size, color) {
  return h_flex().size(size).flex_none().items_center().justify_center().rounded(Math.round(size * 0.26))
    .bg(tint(color, "1f"))
    .child(svg(path).size(Math.round(size * 0.5)).text_color(color));
}

/** The mouse down of a text field: the dialog takes the keyboard on a click, and a text field must keep it. */
export const keepFocus = (_e, cx) => cx.stop_propagation();

/** A field with a magnifier. `count`: the text at the right end. */
export function searchBox(t, id, input, { active, count = "", onClear }) {
  return h_flex().id(id).h(32).px(10).gap(8).items_center().rounded(8).bg(t.background)
    .border_1().border_color(active ? t.accent : t.border).cursor_text()
    .on_mouse_down("left", keepFocus)
    .child(ico("search", 13, active ? t.accent : t.dim))
    .child(Input.new(input).h_full().flex_1().min_w(0).text_size(12.5))
    .when(Boolean(count), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(count)))
    .when(active, (el) => el.child(iconButton(t, `${id}-clear`, "close", "Clear", onClear, { size: 20 })));
}

/** A centered message for a page that has nothing to show. */
export function emptyState(t, icon, text, color = t.dim) {
  return v_flex().size_full().p(24).gap(10).items_center().justify_center()
    .child(ico(icon, 26, color))
    .child(div().max_w(460).text_size(12.5).text_color(color).child(text));
}

/** A key cap: "Ctrl+P". */
export function kbd(t, label) {
  return div().h(22).px(7).flex().items_center().rounded(6).text_size(11.5).font_medium()
    .bg(t.raised).border_1().border_color(t.border).text_color(t.foreground).child(label);
}
