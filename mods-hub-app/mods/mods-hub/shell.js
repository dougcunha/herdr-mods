// The frame of the PowerMods dialog: the pages at the left with the state of the kit below them, and the title and
// the body of the shown page at the right. In a narrow window the left column shows icons only.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ico, iconButton, iconTile, textButton, tint } from "./ui.js";
import { glyph } from "./icons.js";

const SIDE = 208, RAIL = 58, PAD = 20;
/** Below this width, the left column shows icons only. */
const NARROW = 820;

/** The size of the body of a page, from the measured size of the dialog: `{ width, rail }`. */
export function frame(size) {
  const width = size?.width ?? 1100, rail = width < NARROW;
  return { rail, width: Math.max(280, width - (rail ? RAIL : SIDE) - 2 * PAD) };
}

/** 1 page in the left column. `badge`: { text, color }. */
function navItem(t, rail, { key, label, icon, on, badge, onClick }) {
  return h_flex().id(`mu-tab-${key}`).w_full().h(34).flex_none().px(rail ? 0 : 10).gap(10).items_center().rounded(8).cursor_pointer()
    .when(rail, (el) => el.justify_center().tooltip(label))
    .bg(on ? tint(t.accent, "24") : t.chrome)
    .text_color(on ? t.foreground : t.muted).text_size(12.5)
    .when(on, (el) => el.font_medium())
    .hover((st) => st.bg(on ? tint(t.accent, "33") : t.hover).text_color(t.foreground))
    .on_click((_e, cx) => onClick(cx))
    .child(ico(icon, 15, on ? t.accent : badge && rail ? badge.color : t.muted))
    .when(!rail, (el) => el.child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(badge), (x) => x.child(div().flex_none().text_size(11).font_medium().text_color(badge.color).child(badge.text))));
}

/** The state of the kit: the version, Check now, and Update and Skip when GitHub has a newer version. */
function statusCard(t, rail, s) {
  if (rail) {
    return v_flex().w_full().flex_none().gap(4).items_center()
      .when(s.update, (el) => el.child(iconButton(t, "mu-go", "download", `${s.title}. ${s.text}`, s.onUpdate, { size: 34, color: t.accent }))
        .child(iconButton(t, "mu-skip", "close", "Skip: hide this version until a newer one comes", s.onSkip, { size: 34 })))
      .child(iconButton(t, "mu-check", s.update ? "refresh" : s.icon, `${s.title}. ${s.text}. Click to check now.`, s.onCheck, { size: 34, busy: s.checking, color: s.color }));
  }
  return v_flex().w_full().flex_none().p(10).gap(9).rounded(10).bg(t.popover).border_1().border_color(s.update ? tint(t.accent, "66") : t.border)
    .child(h_flex().w_full().gap(9).items_center()
      .child(ico(s.icon, 16, s.color))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(12).font_medium().child(s.title))
        .child(div().text_size(11).text_color(t.dim).child(s.text))))
    .when(s.update, (el) => el.child(textButton(t, "mu-go", "Update mods", s.onUpdate, { tone: "solid", icon: "download", full: true })))
    .when(Boolean(s.back), (el) => el.child(textButton(t, "mu-back", "Return to stable", s.onUpdate, { icon: "download", full: true, tooltip: "Leave the beta now, or keep it: the next stable release updates it" })))
    .child(h_flex().w_full().gap(6)
      .child(div().flex_1().min_w(0).child(textButton(t, "mu-check", s.checking ? "Checking…" : "Check now", s.onCheck, { icon: "refresh", busy: s.checking, full: true })))
      .when(s.update, (el) => el.child(textButton(t, "mu-skip", "Skip", s.onSkip, { tooltip: "Hide this version until a newer one comes" }))));
}

/**
 * The dialog. `pages`: [{ key, label, icon, on, badge, onClick }]. `status`: see statusCard. `head`: { title, subtitle, onBack? }.
 * `body` fills the rest of the page: give it `flex_1` and `min_h(0)`.
 */
export function shell(t, { size, version, pages, status, head, body, onClose }) {
  const { rail } = frame(size);
  const side = v_flex().w(rail ? RAIL : SIDE).flex_none().h_full().p(10).gap(3).bg(t.chrome).border_r(1).border_color(t.border)
    .child(h_flex().w_full().h(40).flex_none().mb(8).px(rail ? 0 : 4).gap(10).items_center().when(rail, (el) => el.justify_center())
      .child(iconTile(glyph("grid"), 30, t.accent))
      .when(!rail, (el) => el.child(v_flex().flex_1().min_w(0)
        .child(div().text_size(14).font_medium().child("PowerMods"))
        .child(div().text_size(11).text_color(t.dim).child(version)))))
    .children(pages.map((p) => navItem(t, rail, p)))
    .child(div().flex_1().min_h(8))
    .child(statusCard(t, rail, status));
  const title = h_flex().w_full().flex_none().h(58).gap(10).items_center()
    .when(Boolean(head.onBack), (el) => el.child(iconButton(t, "mh-back", "back", "Back (Backspace)", head.onBack)))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().text_size(16).font_medium().child(head.title))
      .child(div().truncate().text_size(12).text_color(head.color ?? t.dim).child(head.subtitle)))
    .child(iconButton(t, "mu-close", "close", "Close (Esc)", onClose));
  return h_flex().size_full().overflow_hidden().items_start()
    .child(side)
    .child(v_flex().flex_1().min_w(0).h_full().px(PAD).pb(PAD).child(title).child(body));
}
