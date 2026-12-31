import { openOverlay } from "./resizable-dialog.js";
// The Settings page: the mods with settings at the left, the fields of the chosen mod at the right, 1 card for each
// field, in 2 columns when the window is wide. The filter shows the matching fields of all mods.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { appHome, home, notify, playSound, run } from "herdr";
import { envNames, renderTest } from "./checks.js";
import { boundKeys, prettyKeys } from "./keys.js";
import { renderPlugins } from "./plugins.js";
import { optionsOf, readField, writeField, sameFolder, isInsideHome } from "./fields.js";
import { emptyState, ico, kbd, keepFocus, pill, searchBox, segmented, stepper, textButton, tint, toggle } from "./ui.js";

/** The width of the fields from which they show in 2 columns. */
const TWO_COLUMNS = 760;

/** The Settings page. `width`: the width of the body. */
export function renderSettings(t, view, width) {
  const page = v_flex().w_full().flex_1().min_h(0).gap(12);
  if (view.mods == null) return page.child(emptyState(t, "folder", "Reading the mods folder…"));
  const list = view.sections();
  if (!list.length) return page.child(emptyState(t, "sliders", "No installed kit mod has settings. Run the setup (Update page) to get the newest mods."));
  const found = view.filtered(list), shown = found ? null : view.shownSection(list);
  const total = list.reduce((n, s) => n + s.fields.length, 0);
  const hits = found ? found.reduce((n, s) => n + s.found.length, 0) : total;
  const navWidth = width >= 640 ? 208 : 146, columns = width - navWidth - 14 >= TWO_COLUMNS ? 2 : 1;

  const nav = v_flex().id("mh-sections").w(navWidth).flex_none().h_full().p(6).gap(2).rounded(10).bg(t.background)
    .border_1().border_color(t.border).overflow_y_scrollbar()
    .children((found ?? list).map((s) => {
      const on = s === shown;
      return h_flex().id(`mh-sec-${s.id}`).w_full().h(32).px(9).gap(9).flex_none().items_center().rounded(7).cursor_pointer()
        .text_size(12.5).bg(on ? tint(t.accent, "24") : t.background).text_color(on ? t.foreground : t.muted)
        .when(on, (el) => el.font_medium())
        .hover((st) => st.bg(on ? tint(t.accent, "33") : t.hover))
        .on_click((_e, cx) => view.selectSection(s.id, cx))
        .child(svg(s.icon).size(14).flex_none().text_color(on ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().child(s.label))
        .when(Boolean(found), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child(String(s.found.length))));
    }));

  const fields = v_flex().id(found ? `mh-found-${view.query}` : `mh-fields-${shown.id}`).flex_1().min_w(0).h_full().gap(10).pr(12)
    .overflow_y_scrollbar();
  if (found && !found.length) fields.child(div().w_full().h(200).child(emptyState(t, "search", "No setting matches the filter.")));
  for (const s of found ?? [{ ...shown, found: shown.fields.map((f, i) => ({ f, i })) }]) {
    fields.child(h_flex().w_full().flex_none().gap(8).items_center()
      .child(svg(s.icon).size(14).flex_none().text_color(t.accent))
      .child(div().text_size(13).font_medium().child(s.label)));
    fields.child(groupedCards(t, view, s.id, s.found, columns));
    // The credit of kit.json: the work that the mod is based on, with a link to it.
    if (!found && s.credit) {
      fields.child(h_flex().w_full().flex_none().gap(8).items_center().text_size(11.5).text_color(t.dim)
        .child(ico("info", 13, t.dim))
        .child(div().flex_1().min_w(0).child(s.credit.text))
        .when(Boolean(s.credit.url), (r) => r.child(textButton(t, `mh-credit-${s.id}`, "Open", () => view.openUrl(s.credit.url), { icon: "external" }))));
    }
  }
  return page
    .child(searchBox(t, "mh-filter", view.search, { active: Boolean(view.query), count: found ? `${hits}/${total}` : `${total} settings`,
      onClear: (cx) => view.clearFilter(cx) }).w_full().flex_none())
    .child(h_flex().w_full().flex_1().min_h(0).gap(14).items_start().child(nav).child(fields));
}

/** Render fields flat when ungrouped, or grouped by optional `f.group` in first-seen order. */
function groupedCards(t, view, sectionId, items, columns) {
  const hasGroups = items.some(({ f }) => typeof f.group === "string" && f.group.trim());
  if (!hasGroups) {
    return grid(items.map(({ f, i }) => fieldCard(t, view, sectionId, f, i)), columns);
  }
  const order = [];
  const buckets = new Map();
  for (const entry of items) {
    const label = (typeof entry.f.group === "string" && entry.f.group.trim()) ? entry.f.group.trim() : "General";
    if (!buckets.has(label)) {
      buckets.set(label, []);
      order.push(label);
    }
    buckets.get(label).push(entry);
  }
  return v_flex().w_full().flex_none().gap(14).children(order.map((label, gi) => {
    const list = buckets.get(label);
    return v_flex().w_full().flex_none().gap(8)
      .when(gi > 0, (el) => el.pt(10).border_t_1().border_color(t.border))
      .child(h_flex().w_full().gap(7).items_center()
        .child(div().text_size(10.5).font_medium().text_color(t.muted).child(label.toUpperCase()))
        .child(div().h(17).px(6).flex().items_center().rounded(8).bg(t.raised).text_size(10).text_color(t.dim).child(String(list.length))))
      .child(grid(list.map(({ f, i }) => fieldCard(t, view, sectionId, f, i)), columns));
  }));
}

/** The cards in `columns` columns. Each column has its own height, so a tall card leaves no hole beside it. */
function grid(cards, columns) {
  if (columns === 1 || cards.length === 1) return v_flex().w_full().flex_none().gap(10).children(cards);
  return h_flex().w_full().flex_none().gap(10).items_start().children(Array.from({ length: columns }, (_x, c) =>
    v_flex().flex_1().min_w(0).gap(10).children(cards.filter((_card, i) => i % columns === c))));
}

/** 1 field: the label and the hint at the left, the control at the right (or below, for the wide ones). */
function fieldCard(t, view, section, f, i) {
  const id = view.fieldId(section, f, i);
  const wide = ["plugin-list", "folder-list", "folder-map", "key", "text", "enum", "test"].includes(f.type);
  const control = fieldControl(t, view, id, f);
  return v_flex().w_full().flex_none().p(12).gap(9).rounded(10).bg(t.background).border_1().border_color(t.border)
    .child(h_flex().w_full().gap(12).items_center()
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).font_medium().child(f.label))
        .when(Boolean(f.hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(f.hint))))
      .when(!wide, (el) => el.child(control)))
    // In a row, a segmented control is only as wide as its options.
    .when(wide, (el) => el.child(f.type === "enum" ? h_flex().w_full().child(control) : control));
}

const OUTSIDE_HOME_MSG = "Outside your home folder — Antigravity (agy) cannot discover linked skills from here unless this folder is also added as a workspace.";

function homeWarning(t, message, buttons) {
  return v_flex().w_full().gap(6).p(8).rounded(6).bg(tint(t.blocked, "14")).border_1().border_color(tint(t.blocked, "55"))
    .child(h_flex().w_full().gap(7).items_start()
      .child(ico("alert", 13, t.blocked))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.foreground).child(message)))
    .child(h_flex().gap(6).flex_wrap().children(buttons));
}

/** The control of a field. */
function fieldControl(t, view, id, f) {
  switch (f.type) {
    case "bool": {
      const on = readField(f);
      return toggle(t, id, on, (cx) => { writeField(f, !on); cx.notify(); });
    }
    case "enum":
      return segmented(t, id, optionsOf(f), readField(f), (v, cx) => {
        writeField(f, v);
        const sound = optionsOf(f).find((o) => o.value === v)?.sound;
        if (typeof sound === "string" && sound) { try { playSound(sound); } catch {} }
        cx.notify();
      });
    case "number": {
      const v = readField(f), step = f.step ?? 1, scale = f.scale ?? 1;
      const label = `${Math.round((v / scale) * 100) / 100}${f.unit ? ` ${f.unit}` : ""}`;
      return stepper(t, id, label, (cx) => { writeField(f, v - step); cx.notify(); }, (cx) => { writeField(f, v + step); cx.notify(); });
    }
    case "text": {
      // prepareInputs() makes the state; render must not create it.
      const input = view.inputs.get(id);
      if (!input) return div().text_size(12).text_color(t.dim).child("Loading…");
      const boxBase = h_flex().id(`${id}-box`).h(30).px(10).items_center().rounded(7).bg(t.popover).border_1()
        .border_color(t.input).cursor_text().on_mouse_down("left", keepFocus)
        .child(Input.new(input).h_full().flex_1().min_w(0).text_size(12));
      const hasBtn = Boolean(f.folderPicker || f.workspaceRepo);
      const box = hasBtn ? boxBase.flex_1().min_w(0) : boxBase.w_full();
      const row = hasBtn
        ? h_flex().w_full().gap(6).items_center()
            .child(box)
            .when(Boolean(f.folderPicker), (el) => el.child(textButton(t, `${id}-pick`, "Pick folder…", (cx) => view.pickTextFieldFolder(f, id, cx), { icon: "folder" })))
            .when(Boolean(f.workspaceRepo), (el) => el.child(textButton(t, `${id}-sync`, "Clone / Sync", (cx) => view.syncWorkspaceRepo(f, id, cx), {
              tone: "primary",
              icon: "download",
              busy: view.cloneBusy === id,
            })))
        : box;
      const found = envNames(f);
      const val = readField(f);
      const outside = Boolean(f.homeWarn && val.trim() && !isInsideHome(val, home()));
      if (!found.length && !outside) return row;
      return v_flex().w_full().gap(7)
        .when(found.length > 0, (el) => el.child(h_flex().w_full().gap(6).items_center().flex_wrap()
          .child(div().text_size(11.5).text_color(t.dim).child("Found:"))
          .children(found.map((name) => {
            const on = val === name;
            return h_flex().id(`${id}-env-${name}`).h(22).px(8).gap(5).items_center().rounded(6).cursor_pointer().text_size(11.5)
              .border_1().border_color(on ? tint(t.accent, "66") : t.border).bg(on ? tint(t.accent, "2e") : t.popover)
              .text_color(on ? t.accent : t.foreground).hover((st) => st.bg(on ? tint(t.accent, "40") : t.hover))
              .on_click((_e, cx) => { input.set_value(name); writeField(f, name); cx.notify(); })
              .child(ico(on ? "check" : "plus", 11, on ? t.accent : t.muted)).child(name);
          }))))
        .child(row)
        .when(outside, (el) => el.child(homeWarning(t, OUTSIDE_HOME_MSG, [
          textButton(t, `${id}-use-cache`, "Use home cache", (cx) => view.useTextFieldCache(f, id, cx), {
            tone: "primary",
            icon: "download",
            busy: view.cloneBusy === id,
          }),
        ])));
    }
    case "test": return renderTest(t, id, f);
    case "plugin-list": return renderPlugins(t, view, id, f);
    case "folder-list": {
      const list = readField(f);
      return v_flex().w_full().gap(4)
        .children(list.map((p, i) => h_flex().w_full().min_h(38).px(8).gap(8).items_center().rounded(6)
          .bg(t.popover).border_1().border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(p.replace(/\//g, appHome().includes("\\") ? "\\" : "/")))
          .child(textButton(t, `${id}-rm-${i}`, "Remove", (cx) => {
            writeField(f, list.filter((x) => sameFolder(x) !== sameFolder(p)));
            cx.notify();
          }))))
        .when(!list.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("No folder.")))
        .child(h_flex().pt(2).child(textButton(t, `${id}-add`, "Add folder…", (cx) => view.addFolder(f, cx), { tone: "primary", icon: "plus" })));
    }
    case "folder-map": {
      const rows = readField(f);
      const input = view.inputs.get(id);
      const userHome = home();
      const cacheSub = f.cacheSubdir || "skill-bundles";
      const native = (p) => p.replace(/\//g, appHome().includes("\\") ? "\\" : "/");
      return v_flex().w_full().gap(6)
        .children(rows.map((r, i) => {
          const outside = Boolean(f.homeWarn && r.folder && !isInsideHome(r.folder, userHome));
          const busyKey = `${id}:${r.name.toLowerCase()}`;
          return v_flex().w_full().gap(6)
            .child(h_flex().w_full().min_h(38).px(8).gap(8).items_center().rounded(6)
              .bg(t.popover).border_1().border_color(outside ? tint(t.blocked, "55") : t.border)
              .child(div().w(165).flex_none().truncate().text_size(12).font_medium().child(r.name))
              .child(!r.folder
                ? h_flex().flex_1().min_w(0).gap(6).items_center()
                  .child(pill("Home cache", t.ansi2))
                  .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(`~/.config/herdr-app/cache/${cacheSub}/${r.name}`))
                : div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(native(r.folder)).child(native(r.folder)))
              .when(Boolean(f.optionalFolder && !r.folder), (el) => el.child(textButton(t, `${id}-folder-${i}`, "Custom folder…", (cx) => view.setMapRowFolder(f, r.name, cx), { icon: "folder" })))
              .child(textButton(t, `${id}-rm-${i}`, "Remove", (cx) => {
                writeField(f, rows.filter((x) => x.name.toLowerCase() !== r.name.toLowerCase()));
                cx.notify();
              })))
            .when(outside, (el) => el.child(homeWarning(t, OUTSIDE_HOME_MSG, [
              textButton(t, `${id}-cache-${i}`, "Use home cache", (cx) => view.useMapRowCache(f, id, r, cx), {
                tone: "primary",
                icon: "download",
                busy: view.cloneBusy === busyKey,
              }),
              textButton(t, `${id}-pick-${i}`, "Pick folder…", (cx) => view.setMapRowFolder(f, r.name, cx), { icon: "folder" }),
            ])));
        }))
        .when(!rows.length, (el) => el.child(div().text_size(12).text_color(t.dim).child(f.optionalFolder ? "No other Catalog." : "No row.")))
        .child(h_flex().w_full().pt(2).gap(8).items_center()
          .child(input
            ? h_flex().id(`${id}-box`).flex_1().min_w(0).h(30).px(10).items_center().rounded(7).bg(t.popover).border_1()
              .border_color(t.input).cursor_text().on_mouse_down("left", keepFocus).child(Input.new(input).h_full().flex_1().min_w(0).text_size(12))
            : div().flex_1().text_size(12).text_color(t.dim).child("Loading…"))
          .when(Boolean(f.optionalFolder), (el) => el
            .child(textButton(t, `${id}-add-cache`, "Add (home cache)", (cx) => view.addMapCached(f, id, cx), {
              tone: "primary",
              icon: "plus",
              busy: view.cloneBusy === `${id}:add`,
            }))
            .child(textButton(t, `${id}-add-folder`, "Custom folder…", (cx) => view.addMapRow(f, id, cx), { icon: "folder" })))
          .when(!f.optionalFolder, (el) => el
            .child(textButton(t, `${id}-add`, "Add folder…", (cx) => view.addMapRow(f, id, cx), { tone: "primary", icon: "plus" }))));
    }
    case "key": {
      const bound = boundKeys(f.action);
      const waiting = view.capture?.id === id;
      const ask = waiting && view.keyAsk ? view.keyAsk : null;
      const row = h_flex().w_full().gap(6).items_center().flex_wrap();
      if (ask) {
        return v_flex().w_full().gap(6).p(8).rounded(6).bg(tint(t.blocked, "14")).border_1().border_color(tint(t.blocked, "55"))
          .child(div().text_size(12).text_color(t.foreground).child(`${prettyKeys(ask.chord)} runs “${ask.other}” now.`))
          .child(h_flex().gap(6)
            .child(textButton(t, `${id}-replace`, "Replace", (cx) => view.saveKey(ask.action, ask.chord, true, cx), { tone: "danger" }))
            .child(textButton(t, `${id}-cancel`, "Cancel", (cx) => { view.capture = null; view.keyAsk = null; cx.notify(); })));
      }
      if (waiting) {
        return row
          .child(div().h(24).px(10).flex().items_center().rounded(6).text_size(12).text_color(t.accent)
            .border_1().border_color(t.accent).bg(tint(t.accent, "14")).child("Press the new keys…"))
          .child(textButton(t, `${id}-cancel`, "Cancel", (cx) => { view.capture = null; cx.notify(); }))
          .when(Boolean(view.keyError), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(view.keyError)));
      }
      return row
        .children(bound.length ? bound.map((k) => kbd(t, prettyKeys(k))) : [div().text_size(12).text_color(t.dim).child("No shortcut")])
        .child(textButton(t, `${id}-change`, "Change", (cx) => {
          view.capture = { id, action: f.action };
          view.keyAsk = null;
          view.keyError = null;
          view.handle.focus();
          cx.notify();
        }, { icon: "keyboard" }));
    }
    case "action":
      return textButton(t, id, f.button ?? "Open", () => {
        try {
          if (f.overlay) openOverlay({ kind: "dialog", ...f.overlay });
          else run(f.command, f.args ?? {});
        } catch (e) { notify({ title: "The command failed", body: String(e?.message ?? e), level: "error" }); }
      }, { icon: "play" });
    default:
      return div();
  }
}
