import { withDialog, openOverlay } from "./resizable-dialog.js";
// Session Hub: the agent sessions of every machine in one list. Find one, mark it, read it, continue it,
// or continue it from a handoff (the handoff mod).
//
// The Node engine (engine/) reads the sessions into an index and searches it. The list shows the index
// at once and then reads what changed. Nothing runs while the hub is closed.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, machines, nextCommand, pickFolder, props, readTextFile, run, settings, theme } from "herdr";
import { engine } from "./engine.js";
import { AGENTS, MOD, modOff, slash } from "./settings.js";
import { continueSession, folderExists, liveTerminal, placesOf, shownFolder } from "./continue.js";
import { ago, baseName, button, chip, count, iconButton, input, notice, tint } from "./ui.js";
import { DEMO } from "./demo.js";

const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };
const PAGE = 60; // the rows of 1 page of the list
const TALK = 20; // the messages of 1 page of the conversation
const LONG = 6000; // a longer message shows its start
const message = (e) => String(e?.message ?? e);
const icon = (name) => `mods/${MOD}/${name}.svg`;
const titleOf = (r) => r.name || r.title || r.first || "No title";
const plain = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const DAY = 86400000;
function dayGroup(time) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const t = today.getTime();
  return time >= t ? "Today" : time >= t - DAY ? "Yesterday" : time >= t - 6 * DAY ? "Last 7 days" : time >= t - 29 * DAY ? "Last 30 days" : "Older";
}
const GROUPS = {
  date: ["Date", (r) => dayGroup(r.updated ?? 0)],
  folder: ["Folder", (r) => baseName(r.cwd) || "No folder"],
  agent: ["Agent", (r) => AGENTS[r.agent].name],
};

class SessionHub extends View {
  init(_props, cx) {
    this.width = 1180;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.filter = {}; this.group = "date"; this.limit = PAGE;
    this.result = { rows: [], total: 0, agents: {}, tags: {}, machines: {} };
    this.selected = null; // the key of the shown session
    this.texts = null; this.from = 0;
    this.reading = new Set(); this.problems = {}; // by machine name, "" for this computer
    this.error = ""; this.asking = null; // "place": where Continue opens; "live": the session runs now; "folder": its folder is gone
    this.movedTo = null; // the folder that the person chose in place of the one that is gone
    this.handoffMod = false; this.demo = false;

    this.query = InputState.new({ placeholder: "Search sessions and messages" });
    this.query.on("change", (_e, cx) => this.searchSoon(cx));
    this.nameInput = InputState.new({ placeholder: "Name of this session" });
    this.nameInput.on("submit", (_e, cx) => this.saveName(cx));
    this.nameInput.on("blur", (_e, cx) => this.saveName(cx));
    this.folderInput = InputState.new({ placeholder: "Full path of the folder" });
    this.folderInput.on("submit", (_e, cx) => this.useFolder(cx));
    this.tagInput = InputState.new({ placeholder: "Add a tag" });
    this.tagInput.on("submit", (_e, cx) => this.addTag(cx));

    if (checking()) return;
    this.query.focus();
    cx.timer.after(60, () => this.query.focus());
    cx.spawn(async (cx) => {
      this.handoffMod = Boolean(await readTextFile(`${appHome()}/mods/handoff/mod.json`).catch(() => null));
      await this.search(cx);
      this.refresh(cx);
    });
    // For tests and the preview: `herdr-app do session-hub.<command>` while the hub is on the screen.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "demo") { this.searchSeq = (this.searchSeq ?? 0) + 1; this.demo = true; Object.assign(this, DEMO()); this.filter = {}; this.query.set_value(""); this.nameInput.set_value(""); }
        else if (c === "filters") this.expanded = !this.expanded;
        else if (c === "edit") this.editing = !this.editing;
        else if (c === "refresh") this.refresh(cx);
        else if (c === "headless") this.setFilter({ headless: !this.filter.headless }, cx);
        else if (c === "down" || c === "up") this.move(c === "down" ? 1 : -1, cx);
        else if (c === "favorite") this.mark({ favorite: !this.row()?.favorite }, cx);
        else if (c === "continue") this.askContinue(cx);
        else if (c === "use-folder") this.useFolder(cx);
        else if (c.startsWith("open-")) this.open(c.slice(5), cx);
        else if (c === "handoff") this.handoff(cx);
        else if (c.startsWith("find-")) { this.query.set_value(c.slice(5).replaceAll("+", " ")); this.searchSoon(cx); }
        else if (c.startsWith("group-")) { this.group = c.slice(6); this.reveal(); }
        cx.notify();
      }
    });
  }

  close() {
    const o = props()?.overlay;
    if (o) closeOverlay(o);
  }

  // ---- data

  row() { return this.result.rows.find((r) => r.key === this.selected) ?? null; }

  /** Searches again. A newer search wins over an older one. */
  async search(cx) {
    if (this.demo) return;
    const n = this.searchSeq = (this.searchSeq ?? 0) + 1;
    try {
      const text = this.query.value();
      const result = await engine("search", { filter: { ...this.filter, text, limit: this.limit } });
      if (n !== this.searchSeq) return;
      this.result = result;
      // The shown session stays while it fits. Its conversation goes to the new match.
      if (text !== this.searched && this.texts) this.from = this.firstMatch(this.texts);
      this.searched = text;
      this.error = "";
      if (!this.row()) { this.select(result.rows[0]?.key ?? null, cx); this.reveal(); }
    } catch (e) { if (n === this.searchSeq) this.error = message(e); }
    cx.notify();
  }

  searchSoon(cx) {
    this.limit = PAGE;
    const n = this.typeSeq = (this.typeSeq ?? 0) + 1;
    cx.timer.after(180, (cx) => { if (n === this.typeSeq) cx.spawn((cx) => this.search(cx)); });
  }

  setFilter(patch, cx) {
    this.filter = { ...this.filter, ...patch };
    for (const k of Object.keys(this.filter)) if (this.filter[k] === undefined || this.filter[k] === false) delete this.filter[k];
    this.limit = PAGE;
    cx.spawn((cx) => this.search(cx));
    cx.notify();
  }

  /** Reads what changed on this computer and on every machine that answers, all at the same time. */
  refresh(cx) {
    if (this.demo) return;
    for (const m of [{ name: null }, ...machines().filter((m) => m.name && !m.temporary)]) {
      const key = m.name ?? "";
      if (this.reading.has(key)) continue;
      if (m.layout === "unavailable") { this.problems[key] = "offline"; continue; }
      this.reading.add(key);
      cx.spawn(async (cx) => {
        try {
          const r = await engine("refresh", { machine: m.name ?? null }, 360000);
          const failed = Object.entries(r.errors ?? {}).map(([agent, e]) => `${AGENTS[agent].name}: ${e}`);
          if (failed.length) this.problems[key] = failed.join("; "); else delete this.problems[key];
        } catch (e) { this.problems[key] = message(e); }
        this.reading.delete(key);
        await this.search(cx);
      });
    }
    cx.notify();
  }

  select(key, cx) {
    if (key === this.selected) return;
    this.editing = false; this.showDetail = false;
    this.selected = key; this.texts = null; this.from = 0; this.asking = null; this.movedTo = null;
    const row = this.row();
    this.nameInput.set_value(row?.name ?? "");
    this.tagInput.set_value("");
    if (!row || this.demo) return;
    cx.spawn(async (cx) => {
      try {
        const { texts } = await engine("text", { key });
        if (key !== this.selected) return;
        this.texts = texts;
        this.from = this.firstMatch(texts);
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
    cx.notify();
  }

  /** The page of the first message that has all the words of the search, else 0. */
  firstMatch(texts) {
    const words = plain(this.query.value()).split(/\s+/).filter(Boolean);
    const i = words.length ? texts.findIndex((m) => { const p = plain(m.text); return words.every((w) => p.includes(w)); }) : -1;
    return Math.max(0, i);
  }

  move(by, cx) {
    const rows = this.shownRows(), i = rows.findIndex((r) => r.key === this.selected);
    const next = rows[Math.max(0, Math.min(rows.length - 1, i + by))];
    if (next) {
      const detail = this.showDetail;
      this.select(next.key, cx);
      this.showDetail = detail;
      this.reveal();
    }
  }

  reveal() {
    // Each group heading occupies one scroll item.
    let index = 0;
    for (const [, rows] of this.groups()) {
      const offset = rows.findIndex((r) => r.key === this.selected);
      if (offset >= 0) return this.scroll.scroll_to_item(index + 1 + offset);
      index += rows.length + 1;
    }
  }

  // ---- marks

  mark(patch, cx, row = this.row()) {
    if (!row) return;
    Object.assign(row, patch); // shows at once; the file follows
    cx.notify();
    if (this.demo) return;
    cx.spawn(async (cx) => {
      try { await engine("mark", { key: row.key, patch }); } catch (e) { this.error = message(e); }
      await this.search(cx);
    });
  }

  saveName(cx) {
    const row = this.row(), name = this.nameInput.value().trim();
    if (row && name !== (row.name ?? "")) this.mark({ name: name || null }, cx);
  }

  addTag(cx) {
    const row = this.row(), tag = this.tagInput.value().replace(/\s+/g, " ").trim();
    this.tagInput.set_value("");
    if (row && tag && !row.tags.includes(tag)) this.mark({ tags: [...row.tags, tag] }, cx);
  }

  // ---- actions

  offline(row) { return Boolean(row.machine) && machines().find((m) => m.name === row.machine)?.layout !== "ready"; }
  canContinue(row) { return !row.deleted && !this.offline(row) && Boolean(row.cwd); }

  askContinue(cx) {
    const row = this.row();
    if (!row || !this.canContinue(row)) return;
    this.error = ""; this.movedTo = null;
    if (this.asking) this.asking = null;
    else if (liveTerminal(row)) this.asking = "live";
    else this.askPlace(cx);
    cx.notify();
  }

  /** Asks where to open the session. When its folder is gone, asks for another folder first. */
  askPlace(cx) {
    const row = this.row();
    if (!row) return;
    if (this.demo) { this.asking = "place"; cx.notify(); return; }
    cx.spawn(async (cx) => {
      try {
        const there = await folderExists(row.cwd, row.machine);
        if (row.key !== this.selected) return;
        if (!there) this.folderInput.set_value(slash(shownFolder(row.machine)));
        this.asking = there ? "place" : "folder";
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  /** Takes the typed folder in place of the one that is gone, then asks for the place. */
  useFolder(cx) {
    const row = this.row(), folder = slash(this.folderInput.value().trim()).replace(/^[A-Za-z]:$/, "$&/");
    if (!row || !folder || this.asking !== "folder") return;
    cx.spawn(async (cx) => {
      try {
        if (!/^(\/|[A-Za-z]:(\/|$))/.test(folder)) throw new Error("Type the full path of the folder.");
        const there = await folderExists(folder, row.machine);
        if (row.key !== this.selected || this.asking !== "folder") return;
        if (!there) throw new Error(`This folder does not exist: ${folder}`);
        this.movedTo = folder; this.asking = "place"; this.error = "";
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  browse(cx) {
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Continue in this folder" }).catch(() => null);
      if (dir) { this.folderInput.set_value(slash(dir)); this.useFolder(cx); }
      cx.notify();
    });
  }

  /** The session as Continue opens it: in its own folder, or in the chosen one. */
  target(row) { return this.movedTo ? { ...row, cwd: this.movedTo, moved: true } : row; }

  open(place, cx) {
    const row = this.row();
    if (!row || this.demo) return;
    cx.spawn(async (cx) => {
      try {
        const target = this.target(row);
        await continueSession(target, place);
        this.asking = null; this.movedTo = null;
        if (target !== row) {
          await engine("mark", { key: row.key, patch: { folder: target.cwd } });
          Object.assign(row, { cwd: target.cwd, moved: true });
        }
        this.close();
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  goTo(row) {
    const t = liveTerminal(row);
    if (t) run("pane.focus", { terminal: t.address });
    this.close();
  }

  /** The handoff dialog. When the machine or the agent cannot give the session, it gets the text of the index. */
  handoff(cx) {
    const row = this.row();
    if (!row || this.demo) return;
    cx.spawn(async (cx) => {
      try {
        const file = row.deleted || this.offline(row) ? (await engine("export", { key: row.key })).file : undefined;
        openOverlay({ mod: "handoff", kind: "dialog", width: 720, height: 720, props: { agent: row.agent, id: row.id, machine: row.machine, title: titleOf(row), ...(file ? { file } : {}) } });
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  // ---- view

  render(_cx) {
    if (modOff(MOD)) return offView();
    const t = theme();
    return v_flex().id("session-hub").size_full().bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_size_change(({ width }, cx) => {
        const w = Math.round(width / (settings().zoom || 1));
        if (w !== this.width) { this.width = w; cx.notify(); }
      })
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && props()?.overlay) { this.close(); cx.stop_propagation(); }
        else if (e.key === "enter" && this.width < 800 && !this.showDetail && Boolean(this.row())) {
          this.showDetail = true; cx.notify(); cx.stop_propagation();
        }
        else if (e.key === "down" || e.key === "up") { this.move(e.key === "down" ? 1 : -1, cx); cx.stop_propagation(); }
      })
      .child(this.header(t))
      .when(this.expanded, (e) => e.child(this.filters(t)))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .when(this.width >= 800 || !this.showDetail || !this.row(), (e) => e.child(this.list(t)))
        .when(Boolean(this.row()) && (this.width >= 800 || this.showDetail), (e) => e.child(this.details(t))));
  }

  reset(cx) {
    this.filter = {};
    this.query.set_value("");
    this.setFilter({}, cx);
    this.query.focus();
  }

  header(t) {
    const busy = this.reading.size > 0, n = Object.keys(this.filter).length;
    const compact = this.width < 800;
    return h_flex().flex_none().gap(10).px(16).py(13).items_center().border_b_1().border_color(t.border)
      .when(!compact, (e) => e
        .child(h_flex().size(34).rounded(10).bg(tint(t.accent, "20")).items_center().justify_center()
          .child(svg(icon("sessions")).size(21).text_color(t.accent)))
        .child(div().mr(12).text_size(17).font_medium().child("Session Hub")))
      .child(h_flex().flex_1().min_w(0).h(35).px(11).gap(9).items_center().rounded(9).border_1().border_color(t.input).bg(t.background)
        .child(svg(icon("search")).size(16).flex_none().text_color(t.muted))
        .child(Input.new(this.query).flex_1().min_w(0).h_full().text_size(13))
        .when(Boolean(this.query.value()), (e) => e.child(iconButton(t, "clear-query", "close", (cx) => {
          this.query.set_value(""); this.searchSoon(cx); this.query.focus();
        }, { tooltip: "Clear search", size: 22 }))))
      .child(button(t, "filters", n ? `Filters (${n})` : "Filters", (cx) => { this.expanded = !this.expanded; cx.notify(); },
        { symbol: Object.keys(this.problems).length ? "alert" : "filters", primary: this.expanded || n > 0 }))
      .when(n > 0 && !compact, (e) => e.child(button(t, "clear", "Reset", (cx) => this.reset(cx))))
      .child(busy ? h_flex().size(28).flex_none().items_center().justify_center().child(svg(icon("spinner")).size(16).text_color(t.accent).spin(900))
        : iconButton(t, "hub-refresh", "refresh", (cx) => this.refresh(cx), { tooltip: "Refresh sessions" }))
      .when(Boolean(props()?.overlay), (e) => e.child(iconButton(t, "hub-close", "close", () => this.close(), { tooltip: "Close" })));
  }

  filters(t) {
    const f = this.filter, { agents, tags } = this.result;
    const flip = (patch) => (cx) => this.setFilter(patch, cx);
    const names = [...new Set([...machines().filter((m) => m.name && !m.temporary).map((m) => m.name), ...Object.keys(this.result.machines ?? {}).filter(Boolean)])].sort();
    const line = (label, choices) => h_flex().flex_none().items_start()
      .child(div().w(78).pt(4).text_color(t.muted).child(label))
      .child(h_flex().flex_1().min_w(0).gap(6).flex_wrap().children(choices));
    return v_flex().id("filter-options").max_h(160).overflow_y_scrollbar().gap(8).px(18).py(12).border_b_1().border_color(t.border).bg(t.surface)
      .child(line("Show", [
        chip(t, "f-favorite", "Favorites", Boolean(f.favorite), flip({ favorite: !f.favorite }), { symbol: "star" }),
        chip(t, "f-handoff", "With handoff", Boolean(f.handoff), flip({ handoff: !f.handoff }), { symbol: "handoff" }),
        chip(t, "f-headless", "Include headless", Boolean(f.headless), flip({ headless: !f.headless }), { tooltip: "Include sessions started by programs or agents" }),
        chip(t, "f-reset", "Reset all", false, (cx) => this.reset(cx)),
      ]))
      .child(line("Agent", Object.entries(AGENTS).map(([id, a]) => chip(t, `f-${id}`, `${a.name}  ${agents[id] ?? 0}`, f.agent === id, flip({ agent: f.agent === id ? undefined : id }), { program: a }))))
      .child(line("Machine", [null, ...names].map((m) => chip(t, `f-m-${m ?? "local"}`, m ?? "This computer", f.machine === m, flip({ machine: f.machine === m ? undefined : m }), {
        symbol: this.problems[m ?? ""] ? "alert" : "server", tooltip: this.problems[m ?? ""] ?? "",
      }))))
      .when(Object.keys(tags).length > 0, (e) => e.child(line("Tags", Object.keys(tags).sort().map((tag) =>
        chip(t, `f-t-${tag}`, `#${tag}`, f.tag === tag, flip({ tag: f.tag === tag ? undefined : tag }))))));
  }

  /** The rows in the order of the screen: the groups in the order of their newest session. */
  groups() {
    const by = new Map(), of = GROUPS[this.group][1];
    for (const r of this.result.rows) { const g = of(r); if (!by.has(g)) by.set(g, []); by.get(g).push(r); }
    return [...by];
  }
  shownRows() { return this.groups().flatMap(([, rows]) => rows); }

  list(t) {
    const { rows, total } = this.result;
    const waiting = !rows.length && this.reading.size > 0;
    return v_flex().w(Math.min(440, this.width * 0.38)).when(this.width < 800 || !this.row(), (e) => e.w_full())
      .flex_none().min_h(0).bg(t.background).border_r_1().border_color(t.border)
      .child(h_flex().flex_none().gap(5).px(14).py(12).items_center().flex_wrap()
        .child(div().flex_1().font_medium().text_size(14).child(`${total} session${total === 1 ? "" : "s"}`))
        .children(Object.entries(GROUPS).map(([id, [label]]) => chip(t, `g-${id}`, label, this.group === id, (cx) => {
          this.group = id; this.reveal(); cx.notify();
        }, { tooltip: `Group by ${label.toLowerCase()}` }))))
      .child(v_flex().id("hub-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(9).pb(8)
        .when(!rows.length, (e) => e.child(v_flex().p(16).gap(12).items_center().text_color(t.muted)
          .child(this.error || (waiting ? "Reading sessions…" : "No matching sessions"))
          .when(!waiting && Boolean(this.query.value() || Object.keys(this.filter).length), (x) =>
            x.child(button(t, "empty-reset", "Clear search and filters", (cx) => this.reset(cx))))))
        .children(this.groups().flatMap(([name, list]) => [
          h_flex().flex_none().gap(8).px(7).pt(10).pb(6).items_center().text_size(11.5).font_medium().text_color(t.muted)
            .child(div().truncate().child(name.toUpperCase())).child(div().flex_1().h(1).bg(t.border)),
          ...list.map((r) => this.item(t, r)),
        ]))
        .when(rows.length < total, (e) => e.child(h_flex().justify_center().py(10)
          .child(button(t, "hub-more", `Show ${Math.min(PAGE, total - rows.length)} more`, (cx) => { this.limit += PAGE; cx.spawn((cx) => this.search(cx)); })))));
  }

  item(t, r) {
    const on = r.key === this.selected, a = AGENTS[r.agent];
    const facts = [baseName(r.cwd), r.branch, r.machine, r.account !== "default" && r.account].filter(Boolean).join(" · ");
    return h_flex().id(`row-${r.key}`).flex_none().gap(10).px(10).py(10).items_start().rounded(10).cursor_pointer()
      .border_1().border_color(on ? tint(t.accent, "88") : "#00000000")
      .bg(on ? tint(t.accent, "1e") : "#00000000").when(!on, (e) => e.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.select(r.key, cx); this.showDetail = this.width < 800; this.handle.focus(); cx.notify(); })
      .child(this.avatar(t, a))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_medium().text_color(r.deleted ? t.muted : t.foreground).child(titleOf(r)))
          .when(r.handoffs > 0, (e) => e.child(svg(icon("handoff")).size(13).flex_none().text_color(t.muted)))
          .when(r.favorite, (e) => e.child(svg(icon("star-on")).size(14).flex_none().text_color(t.ansi3))))
        .child(h_flex().gap(8).text_size(11.5).text_color(t.muted)
          .child(div().flex_1().min_w(0).truncate().child(facts))
          .child(div().flex_none().child(r.context ? `${count(r.context)} tok` : "—"))
          .child(div().flex_none().child(r.updated ? ago(r.updated) : "")))
        .when(Boolean(r.hit), (e) => e.child(this.hit(t, r.hit)))
        .when(r.tags.length > 0 || r.deleted, (e) => e.child(h_flex().gap(4).flex_wrap()
          .when(r.deleted, (x) => x.child(this.label(t, "deleted", t.blocked)))
          .children(r.tags.map((tag) => this.label(t, `#${tag}`, t.accent))))));
  }

  avatar(t, a) {
    return h_flex().size(30).flex_none().items_center().justify_center().rounded(9).bg(t.raised)
      .child(a.tint ? svg(a.icon).size(18).text_color(t.foreground) : image(a.icon).size(18));
  }

  label(t, text, color) { return div().px(5).py(1).rounded(4).text_size(10.5).bg(tint(color, "20")).text_color(color).max_w(180).truncate().child(text); }

  /** The found text: char 1 and char 2 mark the words. */
  hit(t, text) {
    const parts = text.replace(/\s+/g, " ").split(/[\u0001\u0002]/);
    return h_flex().overflow_hidden().text_size(11).text_color(t.muted)
      .children(parts.map((p, i) => (i % 2 ? div().flex_none().text_color(t.accent).font_medium().child(p) : div().flex_none().child(p))));
  }

  details(t) {
    const r = this.row();
    const live = liveTerminal(r), can = this.canContinue(r), a = AGENTS[r.agent];
    const why = r.deleted ? "Deleted by the agent" : this.offline(r) ? `${r.machine} is offline` : !r.cwd ? "Unknown folder" : "";
    const path = [r.machine, r.cwd, r.branch].filter(Boolean).join("  ·  ");
    const facts = [r.account !== "default" && r.account, r.model, r.context && `${count(r.context)} tokens`,
      r.created && `started ${ago(r.created)}`, r.headless && "headless"].filter(Boolean).join("  ·  ");
    return v_flex().flex_1().min_w(0).min_h(0)
      .child(v_flex().id(`summary-${r.key}`).when(this.editing || Boolean(this.asking) || r.tags.length > 4 || this.width < 800, (e) => e.max_h(295).overflow_y_scrollbar()).gap(10).px(20).py(16).border_b_1().border_color(t.border)
        .when(this.width < 800, (e) => e.child(h_flex().child(button(t, "back", "Back to sessions", (cx) => {
          this.showDetail = false; this.reveal(); cx.notify();
        }, { symbol: "sessions" }))))
        .child(h_flex().items_center().gap(8).flex_none()
          .child(this.avatar(t, a))
          .child(div().font_medium().child(a.name))
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).truncate().child(facts))
          .when(Boolean(live), (e) => e.child(this.label(t, "Running", t.ansi2)))
          .child(iconButton(t, "d-star", r.favorite ? "star-on" : "star", (cx) => this.mark({ favorite: !r.favorite }, cx),
            { tooltip: r.favorite ? "Remove from favorites" : "Add to favorites", color: r.favorite ? t.ansi3 : t.muted })))
        .child(div().id("session-title").flex_none().text_size(20).font_medium().truncate().tooltip(titleOf(r).slice(0, 500)).child(titleOf(r)))
        .child(h_flex().flex_none().items_center().gap(7).text_color(t.muted)
          .child(svg(icon("folder")).size(14).flex_none())
          .child(div().id("session-folder").flex_1().min_w(0).truncate().tooltip(path).child(path))
          .when(Boolean(r.updated), (e) => e.child(div().flex_none().child(ago(r.updated)))))
        .child(h_flex().flex_none().gap(8).items_center().flex_wrap()
          .child(button(t, "d-continue", this.asking ? "Cancel" : "Continue…", (cx) => this.askContinue(cx), { primary: true, symbol: this.asking ? "close" : "play", disabled: !can }))
          .when(this.handoffMod && !modOff("handoff"), (e) => e.child(button(t, "d-handoff", r.handoffs ? "Saved handoff…" : "Handoff…", (cx) => this.handoff(cx), { symbol: "handoff" })))
          .child(button(t, "d-edit", this.editing ? "Done" : "Name & tags", (cx) => { this.editing = !this.editing; cx.notify(); }))
          .when(!this.editing, (e) => e.children(r.tags.map((tag) => this.label(t, `#${tag}`, t.accent))))
          .when(Boolean(why), (e) => e.child(div().text_size(12).text_color(t.blocked).child(why))))
        .when(this.asking === "live", (e) => e.child(notice(t, "This session runs in a terminal now. Opening it twice can mix its history.", h_flex().gap(6).flex_wrap()
          .child(button(t, "d-go", "Go to the terminal", () => this.goTo(r)))
          .child(button(t, "d-anyway", "Open anyway…", (cx) => this.askPlace(cx))))))
        .when(this.asking === "folder", (e) => e.child(this.missingFolder(t, r)))
        .when(this.asking === "place", (e) => e.child(this.places(t, this.target(r))))
        .when(Boolean(this.error), (e) => e.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
        .when(this.editing, (e) => e.child(h_flex().flex_none().gap(6).items_center().flex_wrap()
          .child(input(t, Input.new(this.nameInput)).w(230))
          .children(r.tags.map((tag) => chip(t, `d-tag-${tag}`, `#${tag} ×`, true, (cx) => this.mark({ tags: r.tags.filter((x) => x !== tag) }, cx), { tooltip: "Remove this tag" })))
          .child(input(t, Input.new(this.tagInput)).w(130)))))
      .child(this.conversation(t, r));
  }

  missingFolder(t, r) {
    return v_flex().flex_none().gap(8)
      .child(notice(t, "The folder of this session does not exist any more. Choose another folder to continue there.", div()))
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(input(t, Input.new(this.folderInput)).flex_1().min_w(200))
        .when(!r.machine, (e) => e.child(button(t, "m-browse", "Browse…", (cx) => this.browse(cx), { symbol: "folder" })))
        .child(button(t, "m-use", "Use this folder", (cx) => this.useFolder(cx), { primary: true })));
  }

  places(t, r) {
    const { here, folder } = placesOf(r);
    return h_flex().gap(6).items_center().flex_wrap()
      .child(div().text_size(11.5).text_color(t.muted).child(this.movedTo ? `Move to ${this.movedTo} and open in` : "Open in"))
      .when(Boolean(folder), (e) => e.child(button(t, "p-folder", `The space ${folder?.name}`, (cx) => this.open("folder", cx))))
      .when(Boolean(here) && here?.id !== folder?.id, (e) => e.child(button(t, "p-here", `This space (${here?.name})`, (cx) => this.open("here", cx))))
      .child(button(t, "p-new", "A new space", (cx) => this.open("new", cx)));
  }

  conversation(t, r) {
    const texts = this.texts;
    const box = v_flex().id(`talk-${r.key}-${this.from}`).flex_1().min_h(0).overflow_y_scrollbar().px(20).py(16).gap(16);
    if (!texts) return box.child(div().text_color(t.dim).child(this.demo ? "" : "Reading…"));
    if (!texts.length) return box.child(div().text_color(t.dim).child(r.headless ? r.first ?? "" : "This session has no text."));
    const to = Math.min(texts.length, this.from + TALK);
    const page = (id, label, from) => h_flex().justify_center().flex_none().child(button(t, id, label, (cx) => { this.from = from; cx.notify(); }));
    return box
      .child(h_flex().flex_none().gap(8).items_center().text_color(t.muted).text_size(11.5)
        .child(div().font_medium().child("CONVERSATION"))
        .child(div().flex_1().child(`${texts.length} message${texts.length === 1 ? "" : "s"}`))
        .when(to < texts.length, (e) => e.child(page("latest", "Latest messages", texts.length - TALK))))
      .when(this.from > 0, (e) => e.child(page("talk-before", `Earlier messages (${this.from})`, Math.max(0, this.from - TALK))))
      .children(texts.slice(this.from, to).map((m, i) => {
        const mine = m.role === "user", text = m.text.length > LONG ? `${m.text.slice(0, LONG)}\n\n… ${m.text.length - LONG} more characters` : m.text;
        return v_flex().flex_none().gap(6).px(13).when(mine, (e) => e.py(12).rounded(10).bg(tint(t.accent, "14")).border_l(3).border_color(t.accent))
          .child(div().text_size(12).font_medium().text_color(mine ? t.accent : t.foreground).child(mine ? "You" : AGENTS[r.agent].name))
          .child(div().w_full().text_size(13.5).child(TextView.markdown(`talk-${r.key}-${this.from + i}`, text).raw_html(false).selectable(true)));
      }))
      .when(to < texts.length, (e) => e.child(page("talk-after", `Later messages (${texts.length - to})`, to)));
  }
}

export default withDialog(SessionHub, "session-hub", { width: 1180, height: 780 });
