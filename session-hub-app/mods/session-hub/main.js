// Session Hub: the agent sessions of every machine in one list. Find one, mark it, read it, continue it,
// or continue it from a handoff (the handoff mod).
//
// The Node engine (engine/) reads the sessions into an index and searches it. The list shows the index
// at once and then reads what changed. Nothing runs while the hub is closed.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, machines, nextCommand, openOverlay, props, readTextFile, run, theme } from "herdr";
import { engine } from "./engine.js";
import { AGENTS, MOD, modOff } from "./settings.js";
import { continueSession, liveTerminal, placesOf } from "./continue.js";
import { ago, baseName, button, chip, count, iconButton, input, notice } from "./ui.js";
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

export default class SessionHub extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.filter = {}; this.group = "date"; this.limit = PAGE;
    this.result = { rows: [], total: 0, agents: {}, tags: {}, machines: {} };
    this.selected = null; // the key of the shown session
    this.texts = null; this.from = 0;
    this.reading = new Set(); this.problems = {}; // by machine name, "" for this computer
    this.error = ""; this.asking = null; // "place": where Continue opens; "live": the session runs now
    this.handoffMod = false; this.demo = false;

    this.query = InputState.new({ placeholder: "Search titles, folders, tags and conversations" });
    this.query.on("change", (_e, cx) => this.searchSoon(cx));
    this.nameInput = InputState.new({ placeholder: "Name of this session" });
    this.nameInput.on("submit", (_e, cx) => this.saveName(cx));
    this.nameInput.on("blur", (_e, cx) => this.saveName(cx));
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
        if (c === "demo") { this.demo = true; Object.assign(this, DEMO()); this.filter = {}; this.query.set_value(""); this.nameInput.set_value(""); }
        else if (c === "refresh") this.refresh(cx);
        else if (c === "headless") this.setFilter({ headless: !this.filter.headless }, cx);
        else if (c === "down" || c === "up") this.move(c === "down" ? 1 : -1, cx);
        else if (c === "favorite") this.mark({ favorite: !this.row()?.favorite }, cx);
        else if (c === "continue") this.askContinue(cx);
        else if (c.startsWith("open-")) this.open(c.slice(5), cx);
        else if (c === "handoff") this.handoff(cx);
        else if (c.startsWith("find-")) { this.query.set_value(c.slice(5).replaceAll("+", " ")); this.searchSoon(cx); }
        else if (c.startsWith("group-")) this.group = c.slice(6);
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
      if (!this.row()) this.select(result.rows[0]?.key ?? null, cx);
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
    this.selected = key; this.texts = null; this.from = 0; this.asking = null;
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
    if (next) this.select(next.key, cx);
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
    this.asking = this.asking ? null : liveTerminal(row) ? "live" : "place";
    cx.notify();
  }

  open(place, cx) {
    const row = this.row();
    if (!row || this.demo) return;
    cx.spawn(async (cx) => {
      try {
        await continueSession(row, place);
        this.asking = null;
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
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && props()?.overlay) { this.close(); cx.stop_propagation(); }
        else if (e.key === "down" || e.key === "up") { this.move(e.key === "down" ? 1 : -1, cx); cx.stop_propagation(); }
      })
      .child(this.header(t))
      .child(this.filters(t))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(this.list(t))
        .child(this.details(t)));
  }

  header(t) {
    const busy = this.reading.size > 0;
    return h_flex().flex_none().gap(12).px(14).py(10).items_center().border_b_1().border_color(t.border)
      .child(svg(icon("sessions")).size(18).flex_none().text_color(t.accent))
      .child(div().flex_none().text_size(14).font_medium().child("Session Hub"))
      .child(h_flex().flex_1().h(30).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
        .child(svg(icon("search")).size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.query).flex_1().h_full().text_size(12.5)))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${this.result.total} session${this.result.total === 1 ? "" : "s"}`))
      .child(busy ? h_flex().size(28).flex_none().items_center().justify_center().child(svg(icon("spinner")).size(14).text_color(t.accent).spin(900))
        : iconButton(t, "hub-refresh", "refresh", (cx) => this.refresh(cx), { tooltip: "Read the sessions again" }))
      .when(Boolean(props()?.overlay), (e) => e.child(iconButton(t, "hub-close", "close", () => this.close(), { tooltip: "Close" })));
  }

  filters(t) {
    const f = this.filter, { agents, tags } = this.result;
    const flip = (patch) => (cx) => this.setFilter(patch, cx);
    const names = [...new Set([...machines().filter((m) => m.name && !m.temporary).map((m) => m.name), ...Object.keys(this.result.machines ?? {}).filter(Boolean)])].sort();
    const problem = (key) => this.problems[key];
    const line = div().w(1).h(16).flex_none().bg(t.border);
    return h_flex().flex_none().gap(6).px(14).py(8).flex_wrap().items_center().border_b_1().border_color(t.border).bg(t.surface)
      .child(chip(t, "f-favorite", "Favorites", Boolean(f.favorite), flip({ favorite: !f.favorite }), { symbol: "star" }))
      .child(chip(t, "f-handoff", "With handoff", Boolean(f.handoff), flip({ handoff: !f.handoff }), { symbol: "handoff" }))
      .child(line)
      .children(Object.entries(AGENTS).map(([id, a]) => chip(t, `f-${id}`, `${a.name} ${agents[id] ?? 0}`, f.agent === id, flip({ agent: f.agent === id ? undefined : id }), { program: { icon: a.icon, tint: a.tint } })))
      .when(names.length > 0, (e) => e.child(div().w(1).h(16).flex_none().bg(t.border))
        .children([null, ...names].map((m) => chip(t, `f-m-${m ?? "local"}`, m ?? "This computer", f.machine === m, flip({ machine: f.machine === m ? undefined : m }), {
          symbol: problem(m ?? "") ? "alert" : "server", tooltip: problem(m ?? "") ?? "",
        }))))
      .child(div().w(1).h(16).flex_none().bg(t.border))
      .child(chip(t, "f-headless", "Headless", Boolean(f.headless), flip({ headless: !f.headless }), { tooltip: "Also show the sessions that a program or another agent started" }))
      .children(Object.keys(tags).sort().slice(0, 20).map((tag) => chip(t, `f-t-${tag}`, `#${tag}`, f.tag === tag, flip({ tag: f.tag === tag ? undefined : tag }))));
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
    return v_flex().w(430).flex_none().min_h(0).border_r_1().border_color(t.border)
      .child(h_flex().flex_none().gap(6).px(12).py(7).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Group by"))
        .children(Object.entries(GROUPS).map(([id, [label]]) => chip(t, `g-${id}`, label, this.group === id, (cx) => { this.group = id; cx.notify(); }))))
      .child(v_flex().id("hub-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(8).pb(8)
        .when(!rows.length, (e) => e.child(div().p(12).text_color(t.dim).child(this.error || (waiting ? "Reading the sessions of your agents…" : "No session fits."))))
        .children(this.groups().map(([name, list]) => v_flex().flex_none()
          .child(div().px(6).pt(10).pb(4).text_size(11).font_medium().text_color(t.dim).child(name))
          .children(list.map((r) => this.item(t, r)))))
        .when(rows.length < total, (e) => e.child(h_flex().justify_center().py(10)
          .child(button(t, "hub-more", `Show ${Math.min(PAGE, total - rows.length)} more`, (cx) => { this.limit += PAGE; cx.spawn((cx) => this.search(cx)); })))));
  }

  item(t, r) {
    const on = r.key === this.selected, a = AGENTS[r.agent];
    const facts = [baseName(r.cwd), r.branch, r.machine, r.account !== "default" && r.account].filter(Boolean).join(" · ");
    return h_flex().id(`row-${r.key}`).flex_none().gap(9).px(8).py(7).items_start().rounded(8).cursor_pointer()
      .bg(on ? t.selected : "#00000000").when(!on, (e) => e.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.select(r.key, cx); cx.notify(); })
      .child(div().pt(2).flex_none().child(a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().font_medium().text_color(r.deleted ? t.muted : t.foreground).child(titleOf(r)))
          .when(r.handoffs > 0, (e) => e.child(svg(icon("handoff")).size(11).flex_none().text_color(t.dim)))
          .when(r.favorite, (e) => e.child(svg(icon("star-on")).size(11).flex_none().text_color(t.ansi3))))
        .child(h_flex().gap(8).text_size(11).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(facts))
          .child(div().flex_none().child(r.context ? `${count(r.context)} tok` : "—"))
          .child(div().flex_none().child(r.updated ? ago(r.updated) : "")))
        .when(Boolean(r.hit), (e) => e.child(this.hit(t, r.hit)))
        .when(r.tags.length > 0 || r.deleted, (e) => e.child(h_flex().gap(4).flex_wrap()
          .when(r.deleted, (x) => x.child(this.label(t, "deleted", t.blocked)))
          .children(r.tags.map((tag) => this.label(t, `#${tag}`, t.accent))))));
  }

  label(t, text, color) { return div().px(5).py(1).rounded(4).text_size(10.5).bg(`${color}1c`).text_color(color).child(text); }

  /** The found text: char 1 and char 2 mark the words. */
  hit(t, text) {
    const parts = text.replace(/\s+/g, " ").split(/[\u0001\u0002]/);
    return h_flex().overflow_hidden().text_size(11).text_color(t.muted)
      .children(parts.map((p, i) => (i % 2 ? div().flex_none().text_color(t.accent).font_medium().child(p) : div().flex_none().child(p))));
  }

  details(t) {
    const r = this.row();
    if (!r) return div().flex_1();
    const live = liveTerminal(r), can = this.canContinue(r);
    const why = r.deleted ? "The agent deleted this session." : this.offline(r) ? `${r.machine} does not answer.` : "";
    const facts = [
      AGENTS[r.agent].name, r.account !== "default" && r.account, r.model, r.context && `${count(r.context)} tokens in context`,
      r.created && `started ${ago(r.created)}`, r.updated && `last activity ${ago(r.updated)}`, r.headless && "headless", live && "runs now",
    ].filter(Boolean).join(" · ");
    return v_flex().flex_1().min_w(0).min_h(0)
      .child(v_flex().flex_none().gap(8).px(16).py(12).border_b_1().border_color(t.border)
        .child(h_flex().gap(8).items_start()
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().text_size(15).font_medium().truncate().child(titleOf(r)))
            .child(div().text_size(11.5).text_color(t.muted).child(facts))
            .child(div().text_size(11.5).text_color(t.dim).truncate().child([r.machine, r.cwd, r.branch].filter(Boolean).join(" · "))))
          .child(iconButton(t, "d-star", r.favorite ? "star-on" : "star", (cx) => this.mark({ favorite: !r.favorite }, cx), { tooltip: r.favorite ? "Remove from the favorites" : "Add to the favorites" })))
        .child(h_flex().gap(8).items_center().flex_wrap()
          .child(button(t, "d-continue", live ? "Continue (runs now)…" : "Continue…", (cx) => this.askContinue(cx), { primary: true, symbol: "play", disabled: !can }))
          .when(this.handoffMod && !modOff("handoff"), (e) => e.child(button(t, "d-handoff", r.handoffs ? "Handoff (saved)…" : "Handoff…", (cx) => this.handoff(cx), { symbol: "handoff" })))
          .child(div().text_size(11.5).text_color(t.dim).child(why)))
        .when(this.asking === "live", (e) => e.child(notice(t, "This session runs in a terminal now. 2 programs in 1 session can mix its history.", h_flex().gap(6)
          .child(button(t, "d-go", "Go to the terminal", () => this.goTo(r)))
          .child(button(t, "d-anyway", "Open anyway…", (cx) => { this.asking = "place"; cx.notify(); })))))
        .when(this.asking === "place", (e) => e.child(this.places(t, r)))
        .when(Boolean(this.error), (e) => e.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(input(t, Input.new(this.nameInput)).w(230))
          .children(r.tags.map((tag) => chip(t, `d-tag-${tag}`, `#${tag} ×`, true, (cx) => this.mark({ tags: r.tags.filter((x) => x !== tag) }, cx), { tooltip: "Remove this tag" })))
          .child(input(t, Input.new(this.tagInput)).w(130))))
      .child(this.conversation(t, r));
  }

  places(t, r) {
    const { here, folder } = placesOf(r);
    return h_flex().gap(6).items_center().flex_wrap()
      .child(div().text_size(11.5).text_color(t.muted).child("Open in"))
      .when(Boolean(folder), (e) => e.child(button(t, "p-folder", `The space ${folder?.name}`, (cx) => this.open("folder", cx))))
      .when(Boolean(here) && here?.id !== folder?.id, (e) => e.child(button(t, "p-here", `This space (${here?.name})`, (cx) => this.open("here", cx))))
      .child(button(t, "p-new", "A new space", (cx) => this.open("new", cx)));
  }

  conversation(t, r) {
    const texts = this.texts;
    const box = v_flex().id(`talk-${r.key}-${this.from}`).flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).gap(12);
    if (!texts) return box.child(div().text_color(t.dim).child(this.demo ? "" : "Reading…"));
    if (!texts.length) return box.child(div().text_color(t.dim).child(r.headless ? r.first ?? "" : "This session has no text."));
    const to = Math.min(texts.length, this.from + TALK);
    const page = (id, label, from) => h_flex().justify_center().flex_none().child(button(t, id, label, (cx) => { this.from = from; cx.notify(); }));
    return box
      .when(this.from > 0, (e) => e.child(page("talk-before", `Earlier messages (${this.from})`, Math.max(0, this.from - TALK))))
      .children(texts.slice(this.from, to).map((m, i) => {
        const mine = m.role === "user", text = m.text.length > LONG ? `${m.text.slice(0, LONG)}\n\n… ${m.text.length - LONG} more characters` : m.text;
        return v_flex().flex_none().gap(3).when(mine, (e) => e.p(10).rounded(8).bg(t.surface).border_1().border_color(t.border))
          .child(div().text_size(11).font_medium().text_color(mine ? t.accent : t.dim).child(mine ? "You" : AGENTS[r.agent].name))
          .child(div().w_full().text_size(12.5).child(TextView.markdown(`talk-${r.key}-${this.from + i}`, text).raw_html(false).selectable(true)));
      }))
      .when(to < texts.length, (e) => e.child(page("talk-after", `Later messages (${texts.length - to})`, to)));
  }
}
