import { withDialog } from "./resizable-dialog.js";
// Handoff: a dialog that continues the work of an agent session in a new session, with a document.
//
// props: { agent, id, machine?, title? } (a session), { terminal } (the session of a terminal), or
// nothing (the focused terminal). The palette and mod.open give nothing; Agent Cards gives a terminal.
//
// The document: a handoff that exists already, a new one from Jev, or a new one from a headless agent.
// The Node engine (engine/) reads the session and writes the document (source.js). launch.js starts
// the new session. The source session never changes.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, knownAgents, machines, nextCommand, notify, pickFolder, props, setShared, shared, spaces, theme } from "herdr";
import { BasePicker } from "./base-picker.js";
import { detectAccounts } from "./accounts.js";
import { SOURCES, engine, make, openFile, readInfo, sourceOf } from "./source.js";
import { MODELS, startSession } from "./launch.js";
import { homeOf, spacesOf } from "./places.js";
import { MOD, jevSettings, slash, writerSettings } from "./settings.js";
import { ago, baseName, button, chip, count, field, iconButton, input, notice, section } from "./ui.js";
import { DEMO } from "./demo.js";

// PowerMods can turn this mod off (shared "herdr-mods.disabled", a list of mod names).
const kitOff = () => { const v = shared("herdr-mods.disabled"); return Array.isArray(v) && v.includes(MOD); };
const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };

const LAST = "handoff.last"; // { [source agent]: { agent, model } }: the last choice
const message = (e) => String(e?.message ?? e);
const slug = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

class Handoff extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.error = "";
    this.busy = null; // the text of the work in progress
    this.info = null;
    this.items = [];
    this.doc = null; // the id of a handoff, "jev" or "agent"
    this.hasKey = false;
    this.agents = []; this.agent = null; this.accounts = []; this.account = null; this.model = "";
    this.machine = null;
    this.place = "folder"; this.spaceId = null; this.picker = null;
    this.over = null; // a Jev handoff over the size limit: it waits for the person

    this.next = TextareaState.new({ placeholder: "Optional. Empty: the agent reads the handoff and waits for you.", value: "", rows: 3 });
    this.modelText = InputState.new({ placeholder: "Empty: the default model" });
    this.folder = InputState.new({ placeholder: "Full path of the folder" });
    this.branch = InputState.new({ placeholder: "Branch" });
    this.folder.on("change", (_e, cx) => { if (this.place === "worktree") this.loadPicker(cx); cx.notify(); });
    this.branch.on("change", (_e, cx) => cx.notify());
    cx.timer.after(40, () => this.handle.focus());

    if (checking()) return;
    this.findSource(cx, 10);

    // For tests and the preview: `herdr-app do handoff.<command>` while the dialog is open.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "demo") { Object.assign(this, DEMO()); this.folder.set_value(this.info.meta.cwd); }
        else if (c === "doc-jev" || c === "doc-agent") this.doc = c.slice(4);
        else if (c === "save") this.save(cx);
        else if (c === "start") this.start(cx);
        else if (c.startsWith("place-")) this.setPlace(c.slice(6), cx);
        else if (c.startsWith("agent-")) this.pickAgent(this.agents.find((a) => a.key === c.slice(6)) ?? this.agent, cx);
        else if (c === "base") { const b = this.picker?.data?.branches[0]; if (b) this.picker.picked = { ref: b.ref, branch: null }; }
        else if (c === "close") this.close();
        cx.notify();
      }
    });
  }

  close() {
    const o = props()?.overlay;
    if (o) closeOverlay(o);
  }

  // ---- data

  /** Finds the session. Right after a start, Herdr does not know the terminals and their labels yet: it tries again. */
  findSource(cx, tries) {
    try {
      this.source = sourceOf(props());
      this.error = "";
      this.load(cx);
    } catch (e) {
      this.error = message(e);
      if (tries > 0) cx.timer.after(500, (cx) => this.findSource(cx, tries - 1));
    }
    cx.notify();
  }

  load(cx) {
    const { machine } = this.source;
    this.machine = machine;
    cx.spawn(async (cx) => {
      const jev = jevSettings();
      try {
        const [checked, listed] = await Promise.all([engine("check", { keyEnv: jev?.keyEnv ?? "" }), engine("list")]);
        this.hasKey = checked.key;
        this.items = listed.items;
      } catch (e) { this.error = message(e); }
      this.doc = this.firstDoc();
      cx.notify();
    });
    cx.spawn(async (cx) => {
      try {
        this.info = await readInfo(this.source);
        this.folder.set_value(slash(this.info.meta.cwd));
        this.branch.set_value(`handoff/${slug(this.info.meta.title) || this.source.id.slice(0, 8)}`);
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
    this.loadMachine(cx);
  }

  /** The handoffs of this session, the newest first. */
  own() { return this.items.filter((i) => i.session === this.source?.id && i.agent === this.source?.agent); }
  jevReady() { return Boolean(jevSettings()) && this.hasKey; }
  firstDoc() { return this.own().find((i) => i.saved)?.id ?? (this.jevReady() ? "jev" : "agent"); }

  /** The agents and the accounts of the machine of the new session. */
  loadMachine(cx) {
    const machine = this.machine;
    this.agents = []; this.agent = null; this.accounts = []; this.account = null;
    const kept = shared("issues.agents")?.[machine ?? "local"]?.list ?? (machine ? null : shared("repo-launcher.agents")?.list);
    if (Array.isArray(kept)) this.useAgents(kept);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine ?? undefined });
        if (machine === this.machine) this.useAgents(list);
      } catch (e) { if (machine === this.machine && !this.agents.length) this.error = `Cannot list the agents: ${message(e)}`; }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      const list = await homeOf(machine).then((h) => detectAccounts(machine, h)).catch(() => []);
      if (machine !== this.machine) return;
      this.accounts = list;
      this.syncAccount();
      cx.notify();
    });
  }

  useAgents(list) {
    this.agents = list.filter((a) => a.installed !== false);
    const last = shared(LAST)?.[this.source?.agent];
    const find = (key) => this.agents.find((a) => a.key === key);
    this.agent = find(this.agent?.key) ?? find(last?.agent) ?? find(SOURCES[this.source?.agent]?.key) ?? this.agents[0] ?? null;
    this.syncModel();
    this.syncAccount();
  }

  syncModel() {
    const last = shared(LAST)?.[this.source?.agent];
    this.model = last?.agent === this.agent?.key ? last?.model ?? "" : "";
    this.modelText.set_value(MODELS[this.agent?.key]?.models ? "" : this.model);
  }

  /** The account of the source session when the agent is the same, else the default one. */
  syncAccount() {
    const list = this.accounts.filter((a) => a.agent === this.agent?.key);
    const from = slash(this.info?.meta.configDir).toLowerCase();
    this.account = list.find((a) => a.dir === this.account?.dir) ?? list.find((a) => from && slash(a.dir).toLowerCase() === from) ?? list[0] ?? null;
  }

  pickAgent(agent, cx) { this.agent = agent; this.account = null; this.syncModel(); this.syncAccount(); cx.notify(); }

  pickMachine(machine, cx) {
    this.machine = machine; this.spaceId = null; this.picker = null;
    // The source folder is a folder of the source machine.
    this.folder.set_value(machine === this.source.machine ? slash(this.info?.meta.cwd) : "");
    this.loadMachine(cx);
    if (this.place === "worktree") this.loadPicker(cx);
  }

  setPlace(place, cx) {
    this.place = place;
    if (place === "space") this.spaceId ??= this.openSpaces()[0]?.id ?? null;
    if (place === "worktree") this.loadPicker(cx);
    cx.notify();
  }

  openSpaces() { return spaces().filter((s) => (s.machine ?? null) === this.machine).sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active))); }

  /** The branch list of a repository. It waits until the person stops typing the folder. */
  loadPicker(cx) {
    const n = this.pickerSeq = (this.pickerSeq ?? 0) + 1;
    this.picker = null;
    cx.timer.after(400, (cx) => {
      const folder = slash(this.folder.value().trim());
      if (n !== this.pickerSeq || this.place !== "worktree" || !folder) return;
      this.picker = new BasePicker(cx, folder, this.machine);
      cx.notify();
    });
  }

  // ---- work

  /** The place of the new session, or null while something is missing. */
  target() {
    const folder = slash(this.folder.value().trim());
    if (this.place === "space") return this.openSpaces().some((s) => s.id === this.spaceId) ? { kind: "space", id: this.spaceId } : null;
    if (!folder) return null;
    if (this.place === "folder") return { kind: "folder", folder };
    const branch = this.branch.value().trim(), choice = branch ? this.picker?.choice(branch) : null;
    return choice ? { kind: "worktree", repo: folder, branch, choice } : null;
  }

  canStart() { return !this.busy && this.info && this.agent && this.doc && Boolean(this.target()); }

  /** The chosen handoff. It makes a new one when the person chose Jev or the agent. */
  async document(saved) {
    const exists = this.items.find((i) => i.id === this.doc);
    if (exists) return exists;
    const how = this.doc === "jev" ? { mode: "jev", jev: jevSettings(), saved } : { mode: "agent", writer: writerSettings(), saved };
    if (how.mode === "jev" && !how.jev) throw new Error("Choose a Jev provider in the settings of Handoff (PowerMods).");
    const { item, stats } = await make(this.source, how);
    this.items = [item, ...this.items];
    this.doc = item.id;
    if (stats?.overLimit) this.over = item.id;
    return item;
  }

  /** Runs the work of a button. An error stays in the dialog. */
  work(cx, text, fn) {
    if (this.busy) return;
    this.busy = text; this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try { await fn(); } catch (e) { this.error = message(e); }
      this.busy = null;
      cx.notify();
    });
  }

  making() { return this.doc === "jev" ? "Jev reads the session…" : this.doc === "agent" ? `${writerSettings().label} writes the handoff…` : "Starting…"; }

  save(cx) {
    this.work(cx, this.making(), async () => {
      const item = await this.document(true);
      if (!item.saved) this.items = (await engine("save", { id: item.id, saved: true })).items;
      notify({ title: "Handoff saved", body: item.title || item.id, level: "success", timeout: 4000 });
    });
  }

  start(cx) {
    if (!this.canStart()) return;
    const place = this.target(), { agent, account, machine } = this;
    const model = MODELS[agent.key]?.models ? this.model : this.modelText.value().trim();
    const nextStep = this.next.value();
    this.work(cx, this.making(), async () => {
      const approved = this.over && this.over === this.doc;
      const item = await this.document(false);
      // Too big: the person decides (see the notice in render).
      if (this.over === item.id && !approved) return;
      await startSession({ agent, account, model, item, nextStep, machine, place });
      setShared(LAST, { ...(shared(LAST) ?? {}), [this.source.agent]: { agent: agent.key, model } });
      this.close();
    });
  }

  remove(cx, id) {
    this.work(cx, "Deleting…", async () => {
      this.items = (await engine("drop", { id })).items;
      if (this.doc === id) this.doc = this.firstDoc();
    });
  }

  // ---- view

  render(_cx) {
    if (kitOff()) return offView();
    const t = theme();
    return v_flex().id("handoff").size_full().bg(t.popover).text_color(t.foreground).text_size(12.5)
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(this.header(t))
      .child(v_flex().id("handoff-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).gap(12)
        .when(Boolean(this.source), (e) => e.child(this.documentSection(t)).child(this.sessionSection(t)).child(this.placeSection(t)).child(this.nextSection(t))))
      .child(this.footer(t));
  }

  header(t) {
    const m = this.info?.meta, s = this.source;
    const facts = [
      s && SOURCES[s.agent].name, s?.machine, m && baseName(m.cwd), m?.branch !== "HEAD" && m?.branch,
      m?.contextTokens && `${count(m.contextTokens)} tokens in context`, m?.updatedAt && ago(m.updatedAt),
    ].filter(Boolean).join(" · ");
    return h_flex().flex_none().gap(12).px(16).py(12).items_center().border_b_1().border_color(t.border)
      .child(h_flex().size(32).flex_none().rounded(9).items_center().justify_center().bg(`${t.accent}22`)
        .child(svg(`mods/${MOD}/handoff.svg`).size(17).text_color(t.accent)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(14).font_medium().child(m?.title || props()?.title || "Handoff"))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(facts || "Continue the work in a new session")))
      .child(iconButton(t, "handoff-close", "close", () => this.close(), { tooltip: "Close" }));
  }

  documentSection(t) {
    const jev = jevSettings(), own = this.own().slice(0, 4), item = own.find((i) => i.id === this.doc);
    const pick = (id) => (cx) => { this.doc = id; this.over = null; cx.notify(); };
    const stale = item && this.info?.meta.updatedAt - (item.sourceUpdatedAt ?? 0) > 1000;
    const about = item
      ? `${item.mode === "jev" ? "Made with Jev" : "Written by an agent"} ${ago(item.createdAt)} · ${count(item.tokens)} tokens · ${item.saved ? "saved" : "goes 30 days after it was made"}`
      : this.doc === "jev"
        ? `Keeps every text and the tool results that still matter, up to ${count(jev?.maxTokens ?? 0)} tokens. Sends the conversation to ${jev?.name ?? "Jev"}.`
        : `${writerSettings().label} reads the conversation and writes a short document. This can take some minutes.`;
    return section(t, "Document", v_flex().gap(8)
      .child(h_flex().gap(6).flex_wrap()
        .children(own.map((i) => chip(t, `doc-${i.id}`, `${i.saved ? "Saved" : "Made"} ${ago(i.createdAt)}`, this.doc === i.id, pick(i.id), { symbol: "history" })))
        .child(chip(t, "doc-jev", "New with Jev", this.doc === "jev", pick("jev"), {
          symbol: "layers", disabled: !this.jevReady(),
          tooltip: !jev ? "Choose a Jev provider in the settings of Handoff (PowerMods)." : this.hasKey ? "" : `The variable ${jev.keyEnv} is empty.`,
        }))
        .child(chip(t, "doc-agent", "New with an agent", this.doc === "agent", pick("agent"), { symbol: "sparkles" })))
      .child(h_flex().gap(8).items_center().min_h(24)
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(about))
        .when(Boolean(item), (e) => e
          .child(iconButton(t, "doc-open", "external", () => openFile(item.file), { tooltip: "Read the document", size: 24 }))
          .child(iconButton(t, "doc-delete", "trash", (cx) => this.remove(cx, item.id), { tooltip: "Delete the document", size: 24 }))))
      .when(Boolean(stale), (e) => e.child(notice(t, "The session changed after this document.",
        button(t, "doc-again", "Make a new one", pick(this.jevReady() ? "jev" : "agent")))))
      .when(Boolean(item) && this.over === item?.id, (e) => e.child(notice(t, `The text alone is over the limit: ${count(item?.tokens)} tokens. Start uses it as it is.`,
        button(t, "doc-use-agent", "Use an agent", pick("agent")))))
      .when(!this.jevReady() && this.doc !== "jev", (e) => e.child(div().text_size(11).text_color(t.dim)
        .child(jev ? `Jev is off: the variable ${jev.keyEnv} is empty.` : "Jev is off: choose a provider in the settings of Handoff (PowerMods)."))));
  }

  sessionSection(t) {
    const m = MODELS[this.agent?.key], accounts = this.accounts.filter((a) => a.agent === this.agent?.key);
    return section(t, "New session", v_flex().gap(8)
      .child(field(t, "Agent", h_flex().gap(6).flex_wrap()
        .when(!this.agents.length, (e) => e.child(div().text_color(t.dim).child("Looking for agents…")))
        .children(this.agents.map((a) => chip(t, `agent-${a.key}`, a.name, this.agent?.key === a.key, (cx) => this.pickAgent(a, cx), { program: a })))))
      .when(accounts.length > 1, (e) => e.child(field(t, "Account", h_flex().gap(6).flex_wrap()
        .children(accounts.map((a) => chip(t, `account-${a.dir}`, a.label, this.account?.dir === a.dir, (cx) => { this.account = a; cx.notify(); }, { tooltip: a.email ?? a.dir }))))))
      .when(Boolean(m), (e) => e.child(field(t, "Model", m?.models
        ? h_flex().gap(6).flex_wrap().children(["", ...m.models].map((x) => chip(t, `model-${x || "default"}`, x || "Default", this.model === x, (cx) => { this.model = x; cx.notify(); })))
        : input(t, Input.new(this.modelText))))));
  }

  placeSection(t) {
    const others = machines().filter((m) => m.name && !m.temporary);
    const folder = slash(this.folder.value().trim());
    const open = this.place === "folder" ? spacesOf(folder, this.machine)[0] : null;
    const places = [["folder", "Folder"], ["space", "Open space"], ["worktree", "New worktree"]];
    const folderRow = (label) => field(t, label, h_flex().gap(6)
      .child(input(t, Input.new(this.folder)).flex_1())
      .when(!this.machine, (e) => e.child(button(t, "folder-browse", "Browse…", (cx) => this.browse(cx)))));
    return section(t, "Place", v_flex().gap(8)
      .when(others.length > 0, (e) => e.child(field(t, "Machine", h_flex().gap(6).flex_wrap()
        .children([{ name: null }, ...others].map((m) => chip(t, `machine-${m.name ?? "local"}`, m.name ?? "This computer", this.machine === (m.name ?? null),
          (cx) => this.pickMachine(m.name ?? null, cx), { symbol: "server", disabled: m.layout === "unavailable", tooltip: m.layout === "unavailable" ? "Offline" : "" }))))))
      .child(field(t, "Open in", h_flex().gap(6).flex_wrap()
        .children(places.map(([id, label]) => chip(t, `place-${id}`, label, this.place === id, (cx) => this.setPlace(id, cx))))))
      .when(this.place === "folder", (e) => e.child(folderRow("Folder"))
        .child(field(t, "", div().text_size(11.5).text_color(t.dim).child(!folder ? "Type a folder." : open ? `A new tab in the space ${open.name}.` : "A new space."))))
      .when(this.place === "space", (e) => e.child(field(t, "Space", h_flex().gap(6).flex_wrap()
        .children(this.openSpaces().map((s) => chip(t, `space-${s.id}`, s.name, this.spaceId === s.id, (cx) => { this.spaceId = s.id; cx.notify(); }))))))
      .when(this.place === "worktree", (e) => e.child(folderRow("Repository"))
        .child(field(t, "Branch", input(t, Input.new(this.branch))))
        .when(Boolean(this.picker), (x) => x.child(field(t, "Base", this.picker?.render(t, this.branch.value().trim(), Boolean(this.busy)))))));
  }

  browse(cx) {
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Use this folder" }).catch(() => null);
      if (dir) this.folder.set_value(slash(dir));
      if (dir && this.place === "worktree") this.loadPicker(cx);
      cx.notify();
    });
  }

  nextSection(t) {
    return section(t, "Next step", div().h(64).px(8).py(5).rounded(7).border_1().border_color(t.input).bg(t.background).overflow_hidden().child(Textarea.new(this.next)));
  }

  footer(t) {
    const text = this.error || (this.busy ? `${this.busy} Keep this dialog open.` : !this.source ? "" : !this.info ? "Reading the session…" : "The earlier session does not change.");
    return h_flex().flex_none().px(16).py(10).gap(8).items_center().border_t_1().border_color(t.border).bg(t.surface)
      .when(Boolean(this.busy) || Boolean(this.source && !this.info && !this.error), (e) => e.child(svg(`mods/${MOD}/spinner.svg`).size(13).flex_none().text_color(t.accent).spin(900)))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(this.error ? t.blocked : t.dim).child(text))
      .child(button(t, "handoff-save", "Save as handoff", (cx) => this.save(cx), { disabled: Boolean(this.busy) || !this.info || Boolean(this.items.find((i) => i.id === this.doc)?.saved) }))
      .child(button(t, "handoff-start", "Start", (cx) => this.start(cx), { primary: true, symbol: "play", disabled: !this.canStart() }));
  }
}

export default withDialog(Handoff, "handoff", { width: 720, height: 720 });
