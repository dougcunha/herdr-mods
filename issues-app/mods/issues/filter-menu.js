import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, theme, closeOverlay, setShared } from "herdr";
import { chooseList, scrolled } from "./choose.js";
import { button, fs } from "./links.js";
import { facets } from "./facets.js";

export class FilterMenu extends View {
  init(_props, cx) {
    const { field, selected } = props();
    this.chosen = new Set(selected);
    this.top = 0;
    this.search = InputState.new({ placeholder: "Search " + facets[field].toLowerCase() });
    this.search.on("change", (_e, cx) => { this.top = 0; cx.notify(); });
    cx.timer.after(60, () => this.search.focus());
  }

  render() {
    const t = theme(), { field, items, storage, overlay } = props();
    const close = () => closeOverlay(overlay);
    return v_flex().w_full().p(10).gap(10).text_color(t.foreground).text_size(fs.meta)
      .child(h_flex().items_center()
        .child(div().flex_1().font_medium().child(facets[field]))
        .child(div().text_color(t.accent).child(this.chosen.size + " selected")))
      .child(items.length ? chooseList(t, {
        id: "filter-" + field, items, chosen: this.chosen, multi: true, search: this.search, top: this.top,
        toggle: (id, cx) => {
          if (this.chosen.has(id)) this.chosen.delete(id);
          else this.chosen.add(id);
          cx.notify();
        },
        wheel: (dy, count, cx) => { this.top = scrolled(this.top, dy, count); cx.notify(); },
      }) : div().py(8).text_color(t.dim).child("No values on the loaded issues."))
      .child(h_flex().items_center().gap(6)
        .child(button(t, "clear", "Clear", cx => { this.chosen.clear(); cx.notify(); }, { kind: "link", small: true }))
        .child(div().flex_1())
        .child(button(t, "cancel", "Cancel", close, { small: true }))
        .child(button(t, "apply", "Apply", () => {
          setShared(storage, this.chosen.size ? [...this.chosen] : null);
          close();
        }, { kind: "primary", small: true })));
  }
}
