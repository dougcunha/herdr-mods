// Small parts that the panel draws again and again.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

// An icon of this mod. `color` is a color of the theme by name, or a hex color.
export const icon = (t, name, size, color) => svg(`mods/files-md/${name}.svg`).size(size).flex_none().text_color(color.startsWith("#") ? color : t[color]);

// A square button with an icon and a tooltip. `on`: the button shows a state that is on.
export const iconButton = (t, id, name, tip, onClick, { on = false, disabled = false } = {}) => h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(6)
  .when(on, el => el.bg(t.selected)).tooltip(tip)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
  .child(icon(t, name, 15, disabled ? "dim" : on ? "accent" : "muted").opacity(disabled ? 0.5 : 1));

// A folder on another machine: a server icon and the machine name, in a hue that no agent status uses.
// (The same chip as in the tabs-dock and kanban bars.)
export const machineChip = (t, machine) => {
  const color = t.ansi5 || t.accent;
  const tint = /^#[0-9a-f]{6}$/i.test(color || "") ? (a) => color + a : () => color;
  return h_flex().id("machine-chip").h(20).px(7).gap(4).flex_none().max_w(140).items_center().rounded(6).text_size(11).font_medium()
    .bg(tint("26")).border_1().border_color(tint("66")).text_color(color)
    .tooltip(`On ${machine}`)
    .child(svg("mods/workspace-chrome/server.svg").size(11).flex_none())
    .child(div().truncate().child(machine));
};
