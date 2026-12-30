import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";

// Keep the same geometry in the wall dialog and the 34 px panel headers.
export function viewSwitch(t, chat, choose) {
  const segment = (mode, label, selected) => {
    const ink = selected ? t.accent_foreground : t.muted;
    return h_flex().id("view-" + mode).h(24).flex_none().items_center().justify_center()
      .rounded(12).px(11).gap(6).text_size(12).font_semibold().text_color(ink)
      .tooltip(selected ? label + " view" : "Switch to " + label)
      .when(selected, e => e.bg(t.accent))
      .when(!selected, e => e.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_, cx) => cx.stop_propagation())
        .on_click((_, cx) => { cx.stop_propagation(); choose(mode); }))
      .child(svg("mods/agent-chat/view-" + mode + ".svg").size(15).flex_none().text_color(ink))
      .child(label);
  };
  return h_flex().flex_none().h(30).p(2).gap(2).items_center().rounded(15)
    .border_1().border_color(t.border).bg(t.background)
    .child(segment("terminal", "Terminal", !chat))
    .child(segment("chat", "Chat", chat));
}
