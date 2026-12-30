import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, TextareaState, ScrollHandle } from "gpui-base";
import { checking, closeOverlay, exec, focused, machines, panes, nextCommand, pickFolder, props, run, settings, shared, spaces, terminals, theme } from "herdr";
import { createHelper } from "./client.js";
import { attachments, addFiles, sentNotice, standalonePayload } from "./attachments.js";
import { Autocomplete } from "./autocomplete.js";
import { fetchCatalog } from "./autocomplete-ui.js";
import { groupTools } from "./binding.js";
import { AGENT_NAMES, ALL_AGENTS, tint, agentIcon, actionButton, renderEntry, renderRequestBanner, renderComposer } from "./chat-ui.js";
import { canHandoffToTerminal, findLiveTerminalForSession, resumeArgv } from "./handoff.js";
import { syncQuestions } from "./question-ui.js";
import { bindSubmit, bindComposer } from "./reply.js";
import { mergeCatalog } from "./session-manager.js";
import { sample } from "./demo.js";

const kitOff = () => (shared("herdr-mods.disabled") ?? []).includes("agent-chat");
const offView = () => { if (props()?.overlay) closeOverlay(props().overlay); return div(); };
const row = () => h_flex().flex_none().items_center().gap(8);
const label = (text, color) => div().text_size(12).text_color(color).truncate().child(text);
const fill = () => div().flex_1();
const folder = cwd => cwd?.split(/[\\/]/).filter(Boolean).pop() || cwd;
function project(machine, path) {
  const f = focused(), all = spaces().filter(s => s.machine === machine);
  const matching = path && panes().find(p => p.cwd === path && all.some(s => s.tabs.some(t => t.id === p.tab)));
  const space = all.find(s => matching && s.tabs.some(t => t.id === matching.tab))
    || all.find(s => s.id === f?.space) || all[0];
  const pane = panes().find(p => p.cwd && space?.tabs.some(t => t.id === p.tab));
  return { id: space?.id, cwd: (space && space.id === f?.space && f.cwd) || pane?.cwd || space?.folder || "" };
}
const location = (r, short = false) => (r.machine ? r.machine + " / " : "") + (short ? folder(r.cwd) : r.cwd);

export default class AgentChat extends View {
  init(_, cx) {
    this.api = createHelper({ data: "agent-chat", server: "mods/agent-chat/helper/server.mjs" });
    this.width = 1040;
    this.rows = [];
    this.drafts = new Map();
    this.open = new Set();
    this.agent = "codex";
    this.machine = spaces().find(s => s.id === focused()?.space)?.machine ?? null;
    this.cwd = project(this.machine).cwd;
    this.path = InputState.new({ value: this.cwd, placeholder: "Absolute path on the remote machine" });
    this.scroll = ScrollHandle.new();
    this.filter = InputState.new({ placeholder: "Filter by title or folder" });
    this.filter.on("change", (_, cx) => cx.notify());
    this.input = TextareaState.new({ placeholder: "Message the agent…", rows: 2 });
    this.input.set_auto_grow(2, 7);
    this.input.on("paste_other", (_, cx) => { if (!this.demo) addFiles(this.files(), cx, "paste"); });
    this.ac = new Autocomplete();
    this.diskCatalog = [];
    this.catalogKey = "";
    bindSubmit(this.input, cx => this.send(cx), (_, cx) => {
      this.ac.sync(this.input.value(), this.input.selected_range().end, this.chat?.agent || this.agent);
      cx.notify();
    });
    this.reset(_?.chatId || props()?.chatId || null);
    if (checking()) return;
    bindComposer(cx);
    this.syncCatalog(cx);
    this.sync(cx);
    cx.timer.every(200, cx => {
      if (!kitOff() && Date.now() >= (this.next ?? 0)) this.sync(cx);
    });
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "demo") {
          this.demo = true;
          this.epoch++;
          Object.assign(this, sample());
          this.id = this.chat.id;
          this.error = "";
        } else if (c.startsWith("open-") && this.rows.some(r => r.id === c.slice(5))) {
          this.select(c.slice(5), cx);
        } else if (c === "focus") this.input.focus();
        cx.notify();
      }
    });
  }

  reset(id) {
    this.epoch = (this.epoch || 0) + 1;
    this.id = id;
    this.chat = null;
    this.offset = 0;
    this.confirm = false;
    this.error = "";
    this.open.clear();
    syncQuestions([]);
    this.ac?.reset();
    this.catalogKey = "";
    this.input.set_value(this.drafts.get(id) || "");
  }
  refreshAutocomplete() {
    this.ac.setItems(mergeCatalog(this.diskCatalog, this.chat?.commands));
  }
  syncCatalog(cx) {
    if (checking() || this.demo) return;
    const agent = this.chat?.agent || this.agent;
    const machine = this.id ? this.chat?.machine : this.machine;
    const cwd = this.chat?.cwd || (machine ? this.path.value().trim() : this.cwd);
    const catalogKey = agent + "\0" + (machine || "") + "\0" + (cwd || "");
    if (catalogKey === this.catalogKey) return;
    this.catalogKey = catalogKey;
    cx.spawn(async cx => {
      const items = await fetchCatalog(exec, { agent, cwd: cwd || "", machine: machine || "" });
      if (this.catalogKey !== catalogKey) return;
      this.diskCatalog = items;
      this.refreshAutocomplete();
      cx.notify();
    });
  }
  select(id, cx) {
    if (this.busy || this.demo) return;
    this.drafts.set(this.id, this.input.value());
    this.reset(id);
    this.menu = false;
    this.next = 0;
    this.syncCatalog(cx);
    this.sync(cx);
    cx.notify();
  }
  sync(cx) {
    if (this.polling || this.busy || kitOff() || this.demo) return;
    this.polling = true;
    const epoch = this.epoch;
    cx.spawn(async cx => {
      try {
        const { rows, chat } = await this.api.rpc(cx, "sync", { id: this.id, rev: this.chat?.rev, offset: this.offset });
        if (epoch !== this.epoch) return;
        const redraw = chat || this.connection || JSON.stringify(rows) !== JSON.stringify(this.rows);
        this.rows = rows;
        this.connection = "";
        if (this.id && !rows.some(r => r.id === this.id)) {
          this.reset(null);
          this.error = "This conversation was removed.";
          cx.notify();
        }
        if (chat) {
          const follow = !this.chat || this.scroll.offset().y + this.scroll.viewport_size().height >= this.scroll.content_size().height - 8;
          syncQuestions(chat.requests);
          this.chat = { ...chat, items: groupTools(chat.items ?? []) };
          this.refreshAutocomplete();
          this.syncCatalog(cx);
          if (follow && !this.offset) this.latest();
        }
        this.next = Date.now() + (this.chat && this.chat.state !== "Ready" ? 0 : 1400);
        if (redraw) cx.notify();
      } catch (e) {
        if (epoch !== this.epoch) return;
        this.connection = String(e.message || e);
        this.next = Date.now() + 5000;
        cx.notify();
      } finally { this.polling = false; }
    });
  }
  latest() {
    const count = this.chat?.items.length || 0;
    if (count) this.scroll.scroll_to_item(count - 1);
  }
  files() {
    return attachments("standalone:" + (this.id || JSON.stringify([this.machine, this.agent, this.machine ? this.path.value() : this.cwd])));
  }
  action(cx, method, params, success, draft) {
    if (this.busy || this.demo || kitOff()) return;
    this.busy = true;
    if (draft) { draft.sending = true; draft.progress = "Sending…"; draft.sentUntil = 0; draft.error = ""; }
    this.error = "";
    this.epoch++;
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (draft?.files.length) {
          const agent = this.id ? this.chat.agent : this.agent;
          const machine = this.id ? this.chat.machine : this.machine;
          const payload = await standalonePayload(params.text, draft.files, agent, machine, this.chat?.host);
          params.text = payload.text;
          if (payload.images.length) params.images = payload.images;
          if (this.closed || kitOff()) throw Error("Chat closed before sending.");
        }
        const result = await this.api.rpc(cx, method, { id: this.id, ...params });
        if (draft) draft.files = [];
        success?.(result, cx);
        if (draft) sentNotice(this.files(), cx);
      } catch (e) { this.error = String(e.message || e); }
      finally {
        if (draft) draft.sending = false;
        this.busy = false;
        this.next = 0;
        cx.notify();
      }
    });
  }
  send(cx) {
    const draft = this.input.value(), text = draft.trim();
    const files = this.files();
    if ((!text && !files.files.length) || files.loading || files.sending || this.busy || this.demo || (this.id && this.chat?.state !== "Ready")) return;
    const cwd = this.machine ? this.path.value().trim() : this.cwd;
    if (!this.id && !cwd) { this.error = "Choose a project folder first."; cx.notify(); return; }
    const space = project(this.machine, cwd).id;
    this.action(cx, "send", { text, cwd, space, machine: this.machine, agent: this.agent, rev: this.chat?.rev }, id => {
      this.drafts.delete(this.id);
      if (this.input.value() === draft) { this.input.set_value(""); this.ac.reset(); }
      this.filter.set_value("");
      this.id = id;
      this.chat = null;
      this.offset = 0;
      this.confirm = false;
    }, files);
  }
  openInTerminal(info) {
    const live = findLiveTerminalForSession(terminals(), info);
    if (live) {
      const pane = panes().find(p => p.terminal === live.address);
      if (pane) run("pane.focus", { pane: pane.id });
      return;
    }
    const argv = resumeArgv(info.agent, info.remote);
    if (!argv) return;
    const targetSpace = project(info.machine, info.cwd).id;
    const name = String(info.title || AGENT_NAMES[info.agent] || info.agent).replace(/\s+/g, " ").slice(0, 40);
    if (!targetSpace) {
      run("space.new", { folder: info.cwd, machine: info.machine ?? "", tab: name, argv });
      return;
    }
    run("tab.new", { space: targetSpace, folder: info.cwd, name, argv });
    run("space.select", { id: targetSpace });
  }
  handoffToTerminal(cx) {
    if (!canHandoffToTerminal(this.chat) || this.busy || this.demo) return;
    this.action(cx, "release", { rev: this.chat.rev }, info => this.openInTerminal(info));
  }
  page(offset, cx) {
    this.offset = offset;
    this.chat.rev = -1;
    this.epoch++;
    this.next = 0;
    this.sync(cx);
  }
  sidebar(t) {
    const q = this.filter.value().toLowerCase();
    const rows = this.rows.filter(r => (r.title + " " + location(r) + " " + (AGENT_NAMES[r.agent] || r.agent)).toLowerCase().includes(q));
    return v_flex().h_full().w(this.width < 520 ? 180 : 232).flex_none().bg(t.background).border_r(1).border_color(t.border).p(12).gap(12)
      .child(row().h(32).child(div().font_semibold().child("Agent Chat")).child(fill())
        .child(actionButton(t, "new", "+ New", cx => this.select(null, cx), true)))
      .child(row().h(32).rounded(7).bg(t.surface).border_1().border_color(t.border).px(8)
        .child(Input.new(this.filter).h_full().flex_1().min_w(0).text_size(12).text_color(t.foreground)))
      .child(label("CONVERSATIONS", t.muted))
      .child(v_flex().id("chats").flex_1().min_h(0).overflow_y_scrollbar().gap(5)
        .when(!rows.length, e => e.child(label(q ? "No matching chats" : "No chats yet", t.dim)))
        .children(rows.map(r => v_flex().id("row-" + r.id).flex_none().p(10).rounded(8).gap(6).cursor_pointer()
          .bg(r.id === this.id ? tint(t.accent, "22") : t.background).hover(s => s.bg(t.raised))
          .on_click((_, cx) => this.select(r.id, cx))
          .child(row().child(agentIcon(t, r.agent)).child(div().flex_1().min_w(0).truncate().font_medium().child(r.title)))
          .child(row().child(label(location(r, true), t.muted)).child(fill()).child(label(r.state, r.state === "Ready" ? t.dim : t.accent))))));
  }
  welcome(t) {
    const hosts = [null, ...machines().filter(m => m.name && m.layout === "ready").map(m => m.name)];
    if (this.machine && !hosts.includes(this.machine)) hosts.push(this.machine);
    const remote = this.machine != null;
    return v_flex().id("chat-project").flex_1().min_h(0).overflow_y_scrollbar().items_center().justify_center().gap(16).p(16)
      .child(div().font_semibold().text_size(22).child("Start a conversation"))
      .child(row().flex_wrap().children(ALL_AGENTS.map(a => actionButton(t, a, AGENT_NAMES[a], cx => { this.agent = a; this.syncCatalog(cx); cx.notify(); }, a === this.agent))))
      .child(label("Run on", t.muted))
      .child(row().w_full().flex_wrap().justify_center().children(hosts.map((host, i) =>
        actionButton(t, "machine-" + i, host || "This computer", cx => {
          if (this.busy || this.machine === host) return;
          this.machine = host;
          this.cwd = project(host).cwd;
          this.path.set_value(this.cwd);
          this.error = "";
          this.syncCatalog(cx);
          cx.notify();
        }, host === this.machine))))
      .when(remote, e => e.child(label("SSH · " + this.machine + " · uses the remote CLI and account", t.muted))
        .child(row().w_full().h(34).px(10).bg(t.background).rounded(7).border_1().border_color(t.border)
          .child(Input.new(this.path).flex_1().h_full().text_size(13).text_color(t.foreground))))
      .when(!remote, e => e.child(row().w_full().justify_center()
        .child(div().min_w(0).truncate().child(this.cwd || "No folder selected"))
        .child(actionButton(t, "pick", "Choose folder", cx => cx.spawn(async cx => {
          try { const path = await pickFolder({ prompt: "Choose a project" }); if (path) { this.cwd = path; this.syncCatalog(cx); } }
          catch (e) { this.error = e.message; }
          cx.notify();
        })))));
  }
  item(t, i, agent = this.chat?.agent) {
    return renderEntry(t, i, {
      agent,
      open: this.open,
      copied: this.copied,
      width: this.width,
      onToggle: (id, cx) => {
        if (this.open.has(id)) this.open.delete(id); else this.open.add(id);
        cx.notify();
      },
      onCopy: (entry, cx) => {
        cx.write_to_clipboard(entry.text);
        this.copied = entry.id;
        cx.notify();
        cx.timer.after(1200, cx => { this.copied = null; cx.notify(); });
      },
    });
  }
  conversation(t) {
    const d = this.chat, request = d.requests[0];
    return v_flex().flex_1().min_h(0).gap(8)
      .child(row().child(agentIcon(t, d.agent)).child(div().font_semibold().child(AGENT_NAMES[d.agent] || d.agent))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(location(d)))
        .when(Boolean(d.model) && this.width > 680, e => e.child(label(d.model, t.muted)))
        .when(Boolean(d.capacity && d.tokens) && this.width > 850, e => e.child(label(Math.round(100 * d.tokens / d.capacity) + "% context", t.muted)))
        .child(label(request ? (request.kind === "question" ? "Question" : "Approval") : d.state, request ? t.ansi3 : t.accent))
        .when(canHandoffToTerminal(d) && !this.demo, e => e.child(actionButton(t, "handoff", "Open in Terminal", cx => this.handoffToTerminal(cx))))
        .when(d.state === "Ready" && !this.demo, e => e.child(actionButton(t, "remove", "Remove", cx => { this.confirm = !this.confirm; cx.notify(); }))))
      .when(this.confirm, e => e.child(row().child(label("Remove local chat history?", t.foreground))
        .child(actionButton(t, "confirm", "Remove chat", cx => this.action(cx, "delete", { rev: d.rev }, () => this.reset(null))))
        .child(actionButton(t, "cancel", "Cancel", cx => { this.confirm = false; cx.notify(); }))))
      .when(d.total > 40, e => e.child(row()
        .when(this.offset + d.items.length < d.total, x => x.child(actionButton(t, "older", "Earlier", cx => this.page(this.offset + 40, cx))))
        .when(this.offset > 0, x => x.child(actionButton(t, "newer", "Newer", cx => this.page(Math.max(0, this.offset - 40), cx))))
        .child(actionButton(t, "last", "Latest", cx => this.offset ? this.page(0, cx) : this.latest()))))
      .child(v_flex().id("thread-" + d.id + "-" + this.offset).flex_1().min_h(0).overflow_y_scrollbar()
        .track_scroll(this.scroll).gap(8).py(6).children(d.items.map(i => this.item(t, i))))
      .when(Boolean(request), e => e.child(renderRequestBanner(t, request, {
        onAllow: cx => this.action(cx, "answer", { request: request.id, allow: true }),
        onDecline: cx => this.action(cx, "answer", { request: request.id, allow: false, ...(request.kind === "question" ? { answers: null } : {}) }),
        onSubmitAnswers: (answers, cx) => this.action(cx, "answer", { request: request.id, answers }),
        onStop: cx => this.action(cx, "stop", { turn: d.turn }),
      })));
  }
  render(cx) {
    if (kitOff()) return offView();
    const t = theme(), narrow = this.width < 750, active = this.chat && this.chat.state !== "Ready";
    const files = this.files();
    return h_flex().id("chat-root").size_full().bg(t.surface).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => { this.width = size.width / settings().zoom; cx.notify(); })
      .when(!narrow || this.menu, e => e.child(this.sidebar(t)))
      .child(v_flex().flex_1().min_w(0).h_full().p(narrow ? 10 : 20).gap(12)
        .when(narrow, e => e.child(actionButton(t, "menu", this.menu ? "Hide chats" : "Chats", cx => { this.menu = !this.menu; cx.notify(); })))
        .child(this.chat ? this.conversation(t) : this.id ? div().flex_1().child("Loading…") : this.welcome(t))
        .when(Boolean(this.connection || this.error), e => e.child(div().text_color(t.foreground).child(this.connection || this.error)))
        .when(!this.chat?.requests.length, e => e.child(renderComposer(t, {
          id: "standalone-reply",
          input: this.input,
          draft: files,
          ac: this.ac,
          machine: this.id ? this.chat?.machine : this.machine,
          busy: files.sending,
          active,
          demo: this.demo,
          hint: this.width < 500 ? "Shift+Enter ↵" : "Enter to send  ·  Shift+Enter for a new line",
          onSubmit: cx => this.send(cx),
          onStop: cx => this.action(cx, "stop", { turn: this.chat.turn }),
          onPickAc: (item, cx) => { this.ac.accept(this.input, item); this.input.focus(); cx.notify(); },
          onAcComplete: cx => { if (this.ac.accept(this.input)) cx.notify(); },
          onAcPrev: cx => { if (this.ac.move(-1)) cx.notify(); },
          onAcNext: cx => { if (this.ac.move(1)) cx.notify(); },
          onAcClose: cx => { if (this.ac.dismiss()) cx.notify(); },
        }))));
  }
}
