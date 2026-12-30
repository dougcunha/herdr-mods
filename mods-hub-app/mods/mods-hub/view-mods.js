// The Mods page: 1 card for each mod with its switch, and the details of the chosen card at the right. In a narrow
// window, the details take the place of the cards.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { state, channel, repoUrlForChannel } from "./setup.js";
import { thirdStatus, compareUrl } from "./mods.js";
import { canTurnOff, isForeign, isOn, withParts } from "./onoff.js";
import { ORIGIN_ICON } from "./icons.js";
import { emptyState, ico, iconTile, pill, searchBox, segmented, textButton, tint, toggle } from "./ui.js";

export const ORIGINS = [["kit", "Kit"], ["third", "Third-party"], ["manual", "Manual"], ["herdr", "Herdr"]];
const ORIGIN_NAME = Object.fromEntries(ORIGINS);
const GAP = 10, CARD = 290, WIDE = 760;

/** A short form of a commit date: "2026-11-07". */
const day = (iso) => String(iso ?? "").slice(0, 10);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What the card and the details say about mod `m`: `{ on, changed, third, color, pills: [[label, color, icon]] }`. */
function status(t, view, m) {
  const ch = view.changes.get(m.name), changed = ch ? ch.changed.length + ch.missing.length : 0;
  const third = m.origin === "third" ? thirdStatus(m.name, view.record) : null, on = isOn(m), pills = [];
  if (m.errors.length) pills.push(["Error", t.blocked, "alert"]);
  if (!on) pills.push(["Off", t.muted, "power"]);
  if (third === "update") pills.push(["Update", t.accent, "download"]);
  if (changed) pills.push([`${changed} changed`, t.ansi3, "pencil"]);
  return { on, changed, third, pills, color: !on ? t.dim : m.errors.length ? t.blocked : t.accent };
}

/** The switch of a mod. A click on it does not choose the card. */
function modSwitch(t, view, m, on, id) {
  const parts = withParts(m, view.mods).slice(1).map((x) => x.title || x.name);
  const what = parts.length ? ` ${parts.join(", ")} goes with it.` : "";
  return div().id(id).flex_none()
    .tooltip(on ? `Turn off: its buttons and blocks go away, nothing is deleted.${what}` : `Turn on.${what}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(view.modBusy === m.name, (el) => el.opacity(0.5))
    .child(toggle(t, `${id}-sw`, on, (cx) => { cx.stop_propagation(); view.turn(m, !on, cx); }));
}

/** `text` cut at a word, so it fits in 2 lines of a card that is `width` px wide (6 px for each character of 12 px text). */
function twoLines(text, width) {
  const max = Math.floor((width - 26) / 6) * 2 - 6;
  return text.length <= max ? text : `${text.slice(0, max).replace(/[\s,.:;(]+\S*$/, "")}…`;
}

function card(t, view, m, width, chosen, showOrigin) {
  const s = status(t, view, m), title = m.title || m.name;
  return v_flex().id(`mh-row-${m.name}`).w(width).flex_none().p(12).gap(9).rounded(10).cursor_pointer()
    .bg(chosen ? tint(t.accent, "14") : t.background).border_1().border_color(chosen ? t.accent : t.border)
    .hover((st) => (chosen ? st : st.bg(t.hover)))
    .on_click((_e, cx) => view.chooseMod(m.name, cx))
    .child(h_flex().w_full().gap(10).items_center()
      .child(iconTile(m.icon, 34, s.color))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).font_medium().text_color(s.on ? t.foreground : t.muted).child(title))
        .child(div().truncate().text_size(11).text_color(t.dim).child(m.name)))
      .when(canTurnOff(m), (el) => el.child(modSwitch(t, view, m, s.on, `mh-on-${m.name}`))))
    // 2 lines of text, so all cards are equally tall.
    .child(div().w_full().h(34).overflow_hidden().text_size(12).line_height("17px").text_color(t.muted)
      .child(twoLines(m.description || ORIGIN_TEXT[m.origin] || "", width)))
    .when(m.origin !== "herdr" || showOrigin || s.pills.length > 0, (box) => box.child(h_flex().w_full().h(19).gap(5).items_center().overflow_hidden()
      .children(s.pills.map(([label, color, icon]) => pill(label, color, icon)))
      .when(showOrigin, (el) => el.child(pill(ORIGIN_NAME[m.origin], t.dim)))
      .when(!s.pills.length && Boolean(m.partOf), (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(`Part of ${m.partOf}`)))
      .when(!s.pills.length && !m.partOf && s.third === "current", (el) => el.child(pill("Up to date", t.ansi2, "check")))
      .when(!s.pills.length && !m.partOf && m.origin === "kit" && Boolean(view.changes.get(m.name)), (el) => el.child(pill("Unchanged", t.ansi2, "check")))));
}

const ORIGIN_TEXT = {
  herdr: "Installed by Herdr. Herdr updates it.",
  manual: "You installed this mod. It is not from this kit, a known third party or Herdr.",
};

/** 1 label and its value. */
const line = (t, label, value, color = t.muted) => v_flex().w_full().gap(2)
  .child(div().text_size(11).text_color(t.dim).child(label))
  .child(div().w_full().text_size(12).text_color(color).child(value));

/** The state of the files of a kit mod. */
function fileLines(t, ch) {
  if (ch === undefined) return [line(t, "Files", "Checking…", t.dim)];
  if (ch === null) return [line(t, "Files", "No hashes in the setup record for this mod.", t.dim)];
  if (!ch.changed.length && !ch.missing.length && !ch.added.length) return [line(t, "Files", "Same as the setup run.", t.ansi2)];
  return [
    ch.changed.length ? line(t, "Changed", ch.changed.join(", "), t.ansi3) : null,
    ch.missing.length ? line(t, "Missing", ch.missing.join(", "), t.blocked) : null,
    ch.added.length ? line(t, "Only here", ch.added.join(", ")) : null,
  ].filter(Boolean);
}

/** The versions of a third-party mod: installed, on GitHub, and the files that differ. */
function thirdLines(t, view, m, ch) {
  const rec = view.record?.third?.[m.name], st = thirdStatus(m.name, view.record), third = state().third ?? {};
  const latest = third.latest?.[m.name], error = third.errors?.[m.name];
  const commit = (c) => `${c.sha ?? c.commit ?? ""}`.slice(0, 7) + ` · ${day(c.date)} · ${c.title ?? ""}`;
  return [
    line(t, "Installed", rec?.commit ? commit(rec) : "Version not recorded. Run the setup (Update page) to record it.", rec?.commit ? t.muted : t.dim),
    line(t, st === "current" ? "On GitHub · up to date" : st === "update" ? "On GitHub · newer version" : "On GitHub",
      latest ? commit(latest) : error ? `Could not check: ${error}` : "Checking…",
      st === "update" ? t.accent : st === "current" ? t.ansi2 : error && !latest ? t.blocked : t.muted),
    // Files that were not as in that commit when the setup ran: the kit's patches, or changes of yours.
    rec?.differs?.length ? line(t, "Not upstream (at the setup run)", rec.differs.join(", "), t.dim) : null,
    ch?.changed.length ? line(t, "Changed after the setup run", ch.changed.join(", "), t.ansi3) : null,
    ch?.missing.length ? line(t, "Missing", ch.missing.join(", "), t.blocked) : null,
  ].filter(Boolean);
}

/** Why a mod has no switch. */
function stateText(view, m, on) {
  if (canTurnOff(m)) return on ? "On" : isForeign(m) ? "Off. Its code does not run, and its buttons and blocks are hidden." : "Off. Its buttons and blocks are hidden and it does no work.";
  if (m.partOf) return `${on ? "On" : "Off"}. Part of ${m.partOf}: it goes on and off with it.`;
  if (m.origin === "herdr") return "Always on. Herdr installs and updates it.";
  return m.required ? "Always on: other mods of the kit need it." : "Always on: it draws a bar of the layouts or this dialog.";
}

/** The question before an uninstall: what goes away and where the folder goes. */
function confirmCard(t, view, m) {
  const c = view.confirm, names = withParts(m, view.mods).map((x) => x.title || x.name);
  const gone = c.refs ? [
    c.refs.panel ? plural(c.refs.panel, "dock button") : "", c.refs.key ? plural(c.refs.key, "shortcut") : "",
    c.refs.block ? plural(c.refs.block, "layout block") : "",
  ].filter(Boolean) : null;
  return v_flex().w_full().p(12).gap(9).rounded(9).bg(tint(t.blocked, "14")).border_1().border_color(tint(t.blocked, "66"))
    .child(h_flex().gap(8).items_center().child(ico("alert", 15, t.blocked))
      .child(div().flex_1().min_w(0).text_size(12.5).font_medium().child(`Uninstall ${names.join(" and ")}?`)))
    .child(div().text_size(12).text_color(t.muted).child(
      `${names.length > 1 ? "The folders move" : "The folder moves"} to backups/ in the Herdr home, so you can put ${names.length > 1 ? "them" : "it"} back.`
      + (gone == null ? " Looking for its buttons and shortcuts…" : gone.length ? ` This also removes ${gone.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : "")))
    .child(h_flex().gap(8)
      .child(textButton(t, "mh-un-yes", view.modBusy === m.name ? "Uninstalling…" : "Uninstall", (cx) => view.uninstall(m, cx),
        { tone: "solid-danger", icon: "trash", busy: view.modBusy === m.name || c.refs == null }))
      .child(textButton(t, "mh-un-no", "Cancel", (cx) => { view.confirm = null; cx.notify(); })));
}

/** The details of the chosen mod. */
function details(t, view, m) {
  const s = status(t, view, m), ch = view.changes.get(m.name), switchable = canTurnOff(m), foreign = isForeign(m);
  const url = compareUrl(m.name, view.record);
  const section = (label, children) => v_flex().w_full().flex_none().gap(9).pt(12).border_t(1).border_color(t.border)
    .child(div().text_size(11).font_medium().text_color(t.dim).child(label)).children(children);
  const links = [
    // While a mod is off, stubs are in the place of its files: turn it on before an update.
    s.on && foreign && (s.third === "update" || s.third === "unrecorded") ? textButton(t, `mh-third-up-${m.name}`,
      s.third === "update" ? "Update with an agent" : "Update and record with an agent", (cx) => view.askThirdUpdate(m.name, cx),
      { tone: "primary", icon: "download" }) : null,
    url && s.third === "update" ? textButton(t, `mh-third-cmp-${m.name}`, "Compare", () => view.openUrl(url), { icon: "compare", tooltip: "Compare the 2 versions on GitHub" }) : null,
    m.settings.length ? textButton(t, `mh-set-${m.name}`, "Settings", (cx) => view.openSettings(m.name, cx), { icon: "sliders" }) : null,
    m.origin === "kit" && m.app ? textButton(t, `mh-readme-${m.name}`, "README", (cx) => view.showReadme(m, cx), { icon: "book", tooltip: `README of ${m.app}` }) : null,
    m.readme ? textButton(t, `mh-third-page-${m.name}`, "GitHub", () => view.openUrl(repoUrlForChannel(m.readme, channel())), { icon: "external", tooltip: repoUrlForChannel(m.readme, channel()) }) : null,
  ].filter(Boolean);
  return v_flex().w_full().gap(12)
    .child(h_flex().w_full().gap(12).items_center()
      .child(iconTile(m.icon, 44, s.color))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(15).font_medium().child(m.title || m.name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(`${m.name} · ${ORIGIN_NAME[m.origin]}`)))
      .when(switchable, (el) => el.child(modSwitch(t, view, m, s.on, `mh-don-${m.name}`))))
    .when(s.pills.length > 0, (el) => el.child(h_flex().w_full().gap(5).flex_wrap().children(s.pills.map(([label, color, icon]) => pill(label, color, icon)))))
    .child(div().w_full().text_size(12.5).text_color(t.muted).child(m.description || ORIGIN_TEXT[m.origin] || ""))
    .when(links.length > 0, (el) => el.child(h_flex().w_full().gap(6).flex_wrap().children(links)))
    .when(foreign, (el) => el.child(section("Manage", [
      view.confirm?.name === m.name ? confirmCard(t, view, m) : h_flex().w_full().gap(8).flex_wrap()
        .when(switchable, (x) => x.child(textButton(t, "mh-turn", s.on ? "Turn off" : "Turn on", (cx) => view.turn(m, !s.on, cx),
          { icon: "power", tone: s.on ? "" : "primary", busy: view.modBusy === m.name })))
        .child(textButton(t, "mh-un", "Uninstall…", (cx) => view.askUninstall(m, cx), { icon: "trash", tone: "danger" })),
    ])))
    .child(section("Details", [
      line(t, "State", stateText(view, m, s.on), s.on ? t.muted : t.ansi3),
      ...(m.origin === "kit" ? fileLines(t, ch) : m.origin === "third" ? thirdLines(t, view, m, ch) : []),
      ...m.errors.map((er) => line(t, er.file, er.text || "(empty)", t.blocked)),
    ]));
}

/** The mods that the page shows: the chosen origin, or all origins that match the search text. */
function shownMods(view) {
  const words = view.modQuery.split(/\s+/).filter(Boolean);
  if (!words.length) return view.mods.filter((m) => m.origin === view.filter);
  return view.mods.filter((m) => {
    const text = `${m.name} ${m.title} ${m.description} ${ORIGIN_NAME[m.origin]}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** The line below the title: the setup record, or the GitHub check of the third-party mods. */
export function modsSubtitle(view) {
  if (view.filter === "third") {
    const at = state().third?.checkedAt, n = view.thirdUpdates().length;
    return `${n ? `${plural(n, "update")} on GitHub. ` : ""}${at ? `GitHub checked ${new Date(at).toLocaleString()}` : "GitHub not checked yet"} (once a day; Check now asks again).`;
  }
  const r = view.record;
  if (!r) return "No setup run recorded. Run the setup (Update page) to check the kit mods for local changes.";
  const branch = r.branch && r.branch !== "main" ? ` · branch ${r.branch}` : "";
  return r.files ? `Setup version ${r.version ?? "?"}${branch}${r.commit ? ` · commit ${String(r.commit).slice(0, 7)}` : ""}. Local changes are compared with that commit.`
    : `Setup version ${r.version ?? "?"}${branch}. The record has no file hashes: run the setup again to check for local changes.`;
}

/** The Mods page. `width`: the width of the body. */
export function renderMods(t, view, width) {
  const page = v_flex().w_full().flex_1().min_h(0).gap(12);
  if (view.mods == null) return page.child(emptyState(t, "folder", "Reading the mods folder…"));
  if (view.modsError && !view.mods.length) return page.child(emptyState(t, "alert", `Could not read the mods folder: ${view.modsError}`, t.blocked));

  const shown = shownMods(view), wide = width >= WIDE;
  // A wide page always shows details: of the chosen mod, else of the first one.
  const chosen = shown.find((m) => m.name === view.openMod) ?? (wide ? shown[0] : null);
  const count = (key) => view.mods.filter((m) => m.origin === key).length;
  const tools = h_flex().w_full().flex_none().gap(10).flex_wrap().items_center()
    .child(segmented(t, "mh-f", ORIGINS.map(([value, label]) => ({ value, label, icon: ORIGIN_ICON[value], count: count(value) })),
      view.modQuery ? null : view.filter, (key, cx) => view.chooseOrigin(key, cx)))
    .child(div().flex_1().min_w(180).max_w(420).child(searchBox(t, "mh-mod-search", view.modSearch,
      { active: Boolean(view.modQuery), count: view.modQuery ? String(shown.length) : "", onClear: (cx) => view.clearModSearch(cx) })));
  if (!wide && chosen) {
    return page.child(h_flex().flex_none().child(textButton(t, "mh-list", "All mods", (cx) => view.chooseMod(null, cx), { icon: "back" })))
      .child(v_flex().id(`mh-detail-${chosen.name}`).w_full().flex_1().min_h(0).overflow_y_scrollbar().pr(10).child(details(t, view, chosen)));
  }

  const side = wide ? Math.round(Math.min(420, Math.max(310, width * 0.32))) : 0;
  const listWidth = width - (side ? side + 14 : 0) - 12;
  const columns = Math.max(1, Math.floor((listWidth + GAP) / (CARD + GAP)));
  const cardWidth = Math.floor((listWidth - GAP * (columns - 1)) / columns);
  const rows = [];
  for (let i = 0; i < shown.length; i += columns) rows.push(shown.slice(i, i + columns));
  const list = v_flex().id(`mh-mods-${view.modQuery ? "all" : view.filter}`).flex_1().min_w(0).h_full().gap(GAP).pr(12).overflow_y_scrollbar()
    .children(rows.length ? rows.map((row) => h_flex().w_full().flex_none().gap(GAP).items_start()
      .children(row.map((m) => card(t, view, m, cardWidth, m === chosen, Boolean(view.modQuery)))))
      : [div().w_full().h(220).child(emptyState(t, "puzzle", view.modQuery ? "No mod matches the search." : "No mod of this kind is installed."))]);
  return page.child(tools).child(h_flex().w_full().flex_1().min_h(0).gap(14).items_start()
    .child(list)
    .when(wide && Boolean(chosen), (el) => el.child(v_flex().id(`mh-detail-${chosen.name}`).w(side).flex_none().h_full().p(16).rounded(10)
      .bg(t.background).border_1().border_color(t.border).overflow_y_scrollbar().child(details(t, view, chosen)))));
}
