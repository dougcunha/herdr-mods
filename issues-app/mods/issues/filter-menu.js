import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, theme, closeOverlay, setShared } from "herdr";
import { chooseList, scrolled } from "./choose.js";
import { button, fs } from "./links.js";
import { modesFor, roles } from "./people-filter.js";
import { facets, facetValue } from "./facets.js";

const statusModes = [{ id: "include", name: "Show only selected" }, { id: "exclude", name: "Hide selected" }];

export class FilterMenu extends View {
  init(_props, cx) {
    const { field, selected } = props();
    this.mode = props().mode;
    this.exclude = Boolean(props().exclude);
    this.chosen = new Set(selected);
    this.top = 0;
    this.search = InputState.new({ placeholder: this.mode ? "Search people" : "Search " + facets[field].toLowerCase() });
    this.search.on("change", (_e, cx) => { this.top = 0; cx.notify(); });
    cx.timer.after(60, () => this.search.focus());
  }

  render() {
    const t = theme(), { field, items, storage, overlay } = props();
    const close = () => closeOverlay(overlay);
    return v_flex().w_full().p(10).gap(10).text_color(t.foreground).text_size(fs.meta)
      .child(h_flex().items_center()
        .child(div().flex_1().font_medium().child(this.mode ? roles[field][0] : facets[field]))
        .when(!this.mode || this.mode === "people", e => e.child(div().text_color(t.accent).child(this.chosen.size + " selected"))))
      .when(Boolean(this.mode), e => e.child(chooseList(t, {
        id: field + "-mode", items: modesFor(field), chosen: new Set([this.mode]), multi: false, top: 0,
        toggle: (id, cx) => { this.mode = id; this.chosen.clear(); cx.notify(); },
        wheel: () => {},
      })).child(div().text_color(t.muted).child("Or select people")))
      .when(field === "status", e => e.child(chooseList(t, {
        id: "status-mode", items: statusModes, chosen: new Set([this.exclude ? "exclude" : "include"]), multi: false, top: 0,
        toggle: (id, cx) => { this.exclude = id === "exclude"; cx.notify(); },
        wheel: () => {},
      })))
      .child(items.length ? chooseList(t, {
        id: "filter-" + field, items, chosen: this.chosen, multi: true, search: this.search, top: this.top,
        toggle: (id, cx) => {
          if (this.chosen.has(id)) this.chosen.delete(id);
          else this.chosen.add(id);
          if (this.mode) this.mode = this.chosen.size ? "people" : "any";
          cx.notify();
        },
        wheel: (dy, count, cx) => { this.top = scrolled(this.top, dy, count); cx.notify(); },
      }) : div().py(8).text_color(t.dim).child("No values on the loaded issues."))
      .child(h_flex().items_center().gap(6)
        .child(button(t, "clear", "Clear", cx => { if (this.mode) this.mode = "any"; this.exclude = false; this.chosen.clear(); cx.notify(); }, { kind: "link", small: true }))
        .child(div().flex_1())
        .child(button(t, "cancel", "Cancel", close, { small: true }))
        .child(button(t, "apply", "Apply", () => {
          if (this.mode) {
            const people = items.filter(p => this.chosen.has(p.id)).map(({ id, name }) => ({ id, name }));
            setShared(storage, this.mode === "any" ? null : { mode: this.mode, people });
          } else setShared(storage, facetValue([...this.chosen], this.exclude));
          close();
        }, { kind: "primary", small: true })));
  }
}
