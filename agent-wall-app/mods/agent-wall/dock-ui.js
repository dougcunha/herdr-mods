import { openOverlay, openPanelDialog } from "./resizable-dialog.js";
// The buttons of the other mods in the bar, as in the Dock and Kanban bars: the pinned panels, the Apps menu and the
// names of the buttons. This layout has no side panel and no tabs, so each panel and view opens in a dialog.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, run, closeOverlay, readTextFile, watchFolder, appHome, props, focused, panes, spaces } from "herdr";
import * as fs from "fs/promises";
import { MOD, icon, tint, stop, iconButton } from "./ui.js";
import { dockItems, findPanel, pinnedIds, readEntries } from "./dock.js";
import { targetOf } from "./target.js";

const KEY_BUTTONS = "kanban.barButtons"; // { pinned: [button id] }, shared with the Dock and Kanban bars
const KEY_DENSITY = "kanban.density"; // "auto" | "compact" | "normal", shared with the same bars
const KEY_DIALOG = "kanban.panelDialog"; // { id, panel }: the open panel dialog. The panels read it to close on Esc
const DENSITIES = ["auto", "compact", "normal"];
const LABELS_WIDE = 1280; // px of bar: from here Auto shows the names, as in the other bars
const APPS_W = 340, APPS_MAX_H = 560, PAD = 5, HEAD = 24, ROW = 32, SUB_ROW = 28, SEP = 9; // px: the menus
const TITLE = 36; // px: the title row of a panel dialog

// The dialogs opened since the app started, in the same list as kanban: shared() stays on the disk after a restart.
const liveDialogs = () => (globalThis.__kanbanPanelDialogs ??= new Set());
const offMods = () => { const v = shared("herdr-mods.disabled"); return new Set(Array.isArray(v) ? v : []); };
const hiddenEntries = () => { const v = shared("dock.hiddenEntries"); return new Set(v && typeof v === "object" ? Object.values(v).flat() : []); };
const pinned = () => pinnedIds(shared(KEY_BUTTONS));
const setPinned = (id, on) => setShared(KEY_BUTTONS, { pinned: on ? [...pinned().filter((x) => x !== id), id] : pinned().filter((x) => x !== id) });
const glyph = (path, size, color) => (String(path).endsWith(".svg") ? svg(path).size(size).flex_none().text_color(color) : image(path).size(size).flex_none());

const density = () => (DENSITIES.includes(shared(KEY_DENSITY)) ? shared(KEY_DENSITY) : "auto");
/** What the settings menu shows for the names of the buttons. */
export const namesLabel = () => ({ auto: "Auto", compact: "Off", normal: "On" })[density()];
export const stepNames = () => setShared(KEY_DENSITY, DENSITIES[(DENSITIES.indexOf(density()) + 1) % DENSITIES.length]);
export const iconsOnly = (width) => (density() === "auto" ? !(width >= LABELS_WIDE) : density() === "compact");

/** Keeps view.entries and view.mods as dock/panels.json and the mods folder have them. */
export function watchEntries(view, cx) {
  view.entries = [];
  view.mods = new Set();
  cx.spawn(async (cx) => {
    for (;;) {
      try {
        view.mods = new Set(await fs.readdir(`${appHome()}/mods`));
        view.entries = readEntries(await readTextFile(`${appHome()}/dock/panels.json`), view.mods);
      } catch {} // a broken file keeps the last good list
      cx.notify();
      try { await watchFolder(`${appHome()}/dock`); } catch { return; }
    }
  });
}

const items = (view) => dockItems({ entries: view.entries, mods: view.mods, off: offMods(), hidden: hiddenEntries(), icons: { files: icon("files"), git: icon("git") } });

// ---- the bar ---------------------------------------------------------------------------

export const softDock = (t, children) => h_flex().h(30).flex_none().px(3).gap(2).items_center().rounded(9)
  .bg(t.surface).border_1().border_color(tint(t.foreground, "14")).children(children);

export function dockButton(t, id, { label, symbol, on = false, tooltip = label, names }, onClick, onRightClick = null) {
  return h_flex().id(id).h(24).px(names ? 8 : 6).gap(5).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
    .tooltip(tooltip)
    .when(on, (e) => e.bg(t.raised).text_color(t.foreground))
    .when(!on, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
    .on_mouse_down("left", stop)
    .when(Boolean(onRightClick), (e) => e.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); onRightClick(); }))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(); })
    .child(glyph(symbol, 14, on ? t.accent : t.muted))
    .when(names, (e) => e.child(label));
}

/** The pinned panels and the Apps button. */
export function dockButtons(t, view, names) {
  const { panels, views, commands } = items(view), pins = pinned(), open = shared(KEY_DIALOG);
  const shown = pins.map((id) => panels.find((p) => p.id === id)).filter(Boolean);
  const isOpen = (p) => Boolean(open?.id && liveDialogs().has(open.id) && open.button === p.id);
  const out = [];
  if (shown.length) out.push(softDock(t, shown.map((p) => dockButton(t, `aw-dock-${p.id}`,
    { label: p.label, symbol: p.icon, on: isOpen(p), names, tooltip: p.tabs.length > 1 ? `${p.label}: ${p.tabs.map((x) => x.title).join(", ")}` : `Open ${p.label}` },
    () => togglePanel(view, p.id),
    () => openOverlay({ mod: MOD, kind: "popup", width: 185, height: PAD * 2 + ROW, props: { part: "unpin", id: p.id } })))));
  if (shown.length < panels.length || views.length || commands.length) out.push(h_flex().id("aw-apps").h(30).px(names ? 9 : 7).gap(5).flex_none().items_center().rounded(9)
    .text_size(12).text_color(t.foreground).cursor_pointer().bg(t.surface).border_1().border_color(tint(t.foreground, "14")).hover((s) => s.bg(t.hover))
    .tooltip("Apps & tools").on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); openApps(view); })
    .child(svg(icon("apps")).size(14).flex_none().text_color(t.ansi5 || t.accent))
    .when(names, (e) => e.child("Apps"))
    .child(svg(icon("chevron-down")).size(10).flex_none().text_color(t.dim)));
  return out;
}

// ---- the panel dialogs -------------------------------------------------------------------

/** Opens the button, panel, view or command `id`. An open panel dialog closes first; the same id only closes it. */
export function togglePanel(view, id) {
  const { panels, views, commands } = items(view);
  const command = commands.find((e) => e.id === id);
  if (command) return run(command.run, command.args ?? {});
  const entry = views.find((e) => e.id === id);
  if (entry?.place === "mod") return run("mod.open", { name: entry.mod }); // the mod chooses its own place
  const hit = entry ? { panel: { id, label: entry.label, icon: entry.icon, tabs: [{ id, title: entry.label, content: { mod: entry.mod, ...(entry.props ? { props: entry.props } : {}) } }] } }
    : findPanel(panels, id === "git-changes" ? "changes" : id);
  if (!hit) return;
  const tab = hit.tab ?? hit.panel.tabs[0], open = shared(KEY_DIALOG);
  if (open?.id) {
    closeOverlay(open.id);
    setShared(KEY_DIALOG, null);
    if (liveDialogs().has(open.id) && open.tab === tab.id) return;
  }
  openPanel(hit.panel, tab);
}

function openPanel(panel, tab) {
  const git = panel.id === "group-git", size = git ? 0.9 : 0.85;
  const space = targetOf({ focused: focused(), panes: panes(), spaces: spaces() })?.space;
  const id = openPanelDialog(tab.content, { owner: MOD, panel: panel.id, label: panel.label,
    icon: panel.icon, space, tabs: panel.tabs, active: tab.id }, {
    kind: "dialog", width: size, height: size,
    layout: { type: "column", background: "background", children: [
      { id: "agent-wall-panel-title", type: "block", size: { px: TITLE }, content: { mod: MOD, props: { part: "panel", panel, tab: tab.id } } },
      { id: `agent-wall-panel-${tab.id}`, type: "block", content: { ...tab.content, props: { ...(tab.content.props ?? {}), modal: true } } },
    ] },
  });
  liveDialogs().add(id);
  // The panels know the Git panel as "changes", with the tab in `active`, as kanban writes it.
  setShared(KEY_DIALOG, { id, button: panel.id, tab: tab.id, panel: git ? "changes" : tab.id,
    ...(git ? { active: { changes: "git-changes", repos: "git-dashboard", prs: "git-pull-requests" }[tab.id] ?? tab.id, mods: panel.tabs.map((x) => x.content.mod) } : {}) });
}

/** The title row takes the keyboard when the dialog opens, else the terminal behind it gets Esc. A field of the panel
 *  can take it later. */
export function initPanel(view, cx) {
  view.overlay = view.props.overlay ?? props()?.overlay ?? shared(KEY_DIALOG)?.id;
  view.handle = cx.focus_handle();
  view.handle.focus();
  cx.timer.after(10, () => view.handle.focus());
}

/** The panel dialog closed: its button is not lit any more. */
export function closedPanel(view) {
  liveDialogs().delete(view.overlay);
  if (view.overlay && shared(KEY_DIALOG)?.id === view.overlay) setShared(KEY_DIALOG, null);
}

export function panelTitle(t, view) {
  const { panel, tab } = view.props, close = () => closeOverlay(view.overlay);
  const to = targetOf({ focused: focused(), panes: panes(), spaces: spaces() });
  return h_flex().id("aw-panel-title").size_full().pl(14).pr(6).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
    .track_focus(view.handle)
    .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); close(); } })
    .child(glyph(panel.icon, 14, t.accent))
    .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child(panel.label))
    .when(Boolean(to), (e) => e.child(div().flex_none().max_w(260).truncate().text_size(12).text_color(t.muted).child(to?.space ?? "")))
    .child(h_flex().flex_1().min_w(0).gap(2).pl(6).items_center().children(panel.tabs.length < 2 ? [] : panel.tabs.map((x) => div().id(`aw-tab-${x.id}`)
      .h(24).px(9).flex().items_center().rounded(6).text_size(12).cursor_pointer()
      .when(x.id === tab, (e) => e.bg(t.raised).text_color(t.foreground)).when(x.id !== tab, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { cx.stop_propagation(); if (x.id !== tab) { close(); openPanel(panel, x); } })
      .child(x.title))))
    .child(iconButton(t, "aw-panel-close", "close", close, { tooltip: "Close (Esc)", size: 26, glyph: 13 }));
}

// ---- the menus ---------------------------------------------------------------------------

export function openApps(view) {
  const { panels, views, commands } = items(view), pins = new Set(pinned());
  const slim = (e) => ({ id: e.id, label: e.label, icon: e.icon });
  const sections = [
    { title: "Panels", rows: panels.filter((p) => !pins.has(p.id)).map((p) => ({ ...slim(p), tag: "Panel", pin: true })) },
    { title: "Views", rows: views.map((e) => ({ ...slim(e), tag: "View" })) },
    { title: "Tools & Quick Actions", rows: commands.map((e) => ({ ...slim(e), tag: e.run === "mod.open" ? "Modal" : "Run", nested: e.nested })) },
  ].filter((s) => s.rows.length);
  if (!sections.length) return;
  const height = PAD * 2 + sections.length * HEAD + (sections.length - 1) * SEP + sections.flatMap((s) => s.rows).reduce((h, r) => h + (r.nested ? SUB_ROW : ROW), 0);
  openOverlay({ mod: MOD, kind: "popup", width: APPS_W, height: Math.min(APPS_MAX_H, height), props: { part: "apps", sections } });
}

export function appsMenu(t, view) {
  const pins = new Set(pinned()), overlay = props()?.overlay ?? view.props.overlay;
  const row = (r) => h_flex().id(`aw-app-${r.id}`).w_full().h(r.nested ? SUB_ROW : ROW).pl(r.nested ? 26 : 9).pr(r.pin ? 4 : 9).gap(7).flex_none().items_center().rounded(7).cursor_pointer()
    .text_size(r.nested ? 12 : 12.5).text_color(r.nested ? t.muted : t.foreground).hover((s) => s.bg(t.hover))
    // The bar has the list of entries, so it opens the panel.
    .on_click((_e, cx) => { cx.stop_propagation(); run(`${MOD}.panel-${r.id}`); closeOverlay(overlay); })
    .child(glyph(r.icon, r.nested ? 13 : 15, t.muted))
    .child(div().flex_1().min_w(0).truncate().child(r.label))
    .child(div().h(18).px(6).flex_none().flex().items_center().rounded(5).text_size(10).font_medium().bg(tint(t.foreground, "12")).text_color(t.muted).child(r.tag))
    .when(Boolean(r.pin), (e) => e.child(iconButton(t, `aw-pin-${r.id}`, "pin", () => setPinned(r.id, !pins.has(r.id)),
      { active: pins.has(r.id), tooltip: pins.has(r.id) ? "Unpin from bar" : "Pin to bar", size: 22, glyph: 12 })));
  return v_flex().id("aw-apps-menu").w_full().max_h(APPS_MAX_H).overflow_y_scrollbar().p(PAD).children((view.props.sections ?? []).flatMap((s, i) => [
    ...(i ? [div().w_full().h(SEP).px(6).flex_none().flex().items_center().child(div().w_full().h(1).bg(t.border))] : []),
    h_flex().w_full().h(HEAD).px(9).flex_none().items_center().text_size(10.5).font_medium().text_color(t.dim).child(s.title),
    ...s.rows.map(row),
  ]));
}

export function unpinMenu(t, view) {
  return v_flex().id("aw-unpin").w_full().p(PAD).child(h_flex().id("aw-unpin-row").w_full().h(ROW).px(10).gap(10).flex_none().items_center().rounded(6).cursor_pointer()
    .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); setPinned(view.props.id, false); closeOverlay(props()?.overlay ?? view.props.overlay); })
    .child(svg(icon("pin")).size(15).flex_none().text_color(t.muted)).child("Unpin from bar"));
}

/** The editor of the pinned buttons (order, pin, unpin) is a menu of kanban; both bars use its list. */
export function openButtonEditor(view) {
  const list = items(view).panels.map(({ id, label, icon }) => ({ id, label, icon })), pins = pinned();
  const on = list.filter((p) => pins.includes(p.id)).length, rest = list.length - on;
  openOverlay({ mod: "kanban", kind: "popup", width: 290, height: Math.min(540, PAD * 2 + HEAD * 2 + Math.max(1, on) * ROW + (rest ? SEP + HEAD + rest * ROW : 0) + 38),
    props: { part: "buttons-menu", items: list } });
}
