import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, TextareaState } from "gpui-base";
import { closeOverlay, agents, appHome, checking, exec, focused, layout, nextCommand, panes, props, run, settings, shared, setShared, spaces, terminals, theme, window } from "herdr";
import { attachments, addFiles, sentNotice, standalonePayload } from "./attachments.js";
import { Autocomplete } from "./autocomplete.js";
import { fetchCatalog } from "./autocomplete-ui.js";
import { AGENT_NAMES, ALL_AGENTS, agentIcon, actionButton, renderEntry, renderRequestBanner, renderComposer } from "./chat-ui.js";
import { createHelper } from "./client.js";
import { deliver } from "./files.js";
import { canHandoffToTerminal, canPromoteToStructured, findLiveTerminalForSession, resumeArgv } from "./handoff.js";
import { syncQuestions } from "./question-ui.js";
import { SessionManager, mergeCatalog } from "./session-manager.js";
import { viewSwitch } from "./view-switch.js";
import Standalone from "./standalone.js";
import { binding, canSubmit, find, visible, groupTools, matchesTerminal } from "./binding.js";
import { sendCommand, bindSubmit, bindComposer } from "./reply.js";

const dialogDrafts = new Map();
const off = () => (shared("herdr-mods.disabled") ?? []).includes("agent-chat");
const views = "agent-chat.viewChoices";
const row = () => h_flex().flex_none().items_center().gap(6);
const title = (s, color) => div().flex_1().min_w(0).truncate().text_color(color).child(s);
const folder = cwd => cwd?.split(/[\\/]/).filter(Boolean).pop() || cwd;
function button(t, id, text, click, active = false) {
  return div().id(id).flex_none().rounded(6).px(10).py(4).font_medium().text_size(12)
    .bg(active ? t.accent : t.raised).text_color(active ? t.accent_foreground : t.foreground)
    .cursor_pointer().hover(s => s.opacity(0.8)).on_click((_, cx) => click(cx)).child(text);
}

export default class AgentChat extends Standalone {
  init(given, cx) {
    this.panel = given?.stack ? given : props();
    if (!this.panel?.stack) return super.init(given, cx);
    const p = this.panel;
    this.header = p.part === "switch";
    this.open = new Set();
    this.scroll = ScrollHandle.new();
    this.drafts = p.dialogTerminal ? dialogDrafts : new Map();
    this.sending = new Set();
    this.ac = new Autocomplete();
    this.diskCatalog = [];
    this.catalogKey = "";
    this.mode = "terminal";
    this.structuredId = null;
    this.structuredPicker = false;
    this.structuredRows = [];
    this.structuredChat = null;
    this.structuredOffset = 0;
    this.structuredAgent = "codex";
    this.structuredCwd = "";
    this.structuredBusy = false;
    this.structuredError = "";
    this.structuredNext = 0;
    this.structuredPolling = false;
    this.structuredEpoch = 0;
    this.confirmPromote = false;
    if (checking()) return;
    if (!this.header) bindComposer(cx);
    if (this.header) {
      cx.spawn(async cx => {
        for (;;) {
          const cmd = await nextCommand();
          if (!visible(layout(), p.stack)) continue;
          if (cmd === "chat" || cmd === "terminal") this.choose(cmd);
          if (cmd === "close" && p.close) run("layout.hide", { id: p.close });
        }
      });
    }
    cx.timer.every(250, cx => this.tick(cx));
    this.tick(cx);
  }

  target() {
    const address = this.panel.dialogTerminal;
    return binding(this.panel.source, address ? { terminal: address } : focused(), agents(), terminals());
  }

  close() {
    this.closed = true;
    if (this.panel?.dialogTerminal && this.input) {
      const draft = this.input.value();
      if (draft) this.drafts.set(this.key, draft);
      else this.drafts.delete(this.key);
      if (this.drafts.size > 50) this.drafts.delete(this.drafts.keys().next().value);
    }
  }

  choose(mode, remember = true) {
    const p = this.panel, target = this.target();
    if (p.dialogTerminal) return run("agent-wall.dialog-" + mode);
    if (mode === "chat" && (off() || !target)) return;
    const child = p.stack + "-" + mode;
    if (remember && target?.id && shared("agent-chat.remember") !== false) {
      const old = shared(views) ?? [];
      setShared(views, [[target.key, mode], ...old.filter(x => x[0] !== target.key)].slice(0, 100));
    }
    if (find(layout(), p.stack)?.active !== child) run("layout.select", { stack: p.stack, child });
  }

  managerFor(cx) {
    this.api ??= createHelper({ data: "agent-chat", server: "mods/agent-chat/helper/server.mjs" });
    return new SessionManager({
      rpc: (method, params) => this.api.rpc(cx, method, params),
      prepareStructured: (text, files, ctx) => standalonePayload(text, files, ctx.agent, ctx.machine, ctx.host),
    });
  }

  refreshAutocomplete() {
    const protocol = this.mode === "structured" ? this.structuredChat?.commands : null;
    this.ac.setItems(mergeCatalog(this.diskCatalog, protocol));
  }

  ensureStructuredInput() {
    if (this.structuredInput) return;
    this.structuredInput = TextareaState.new({ value: "", rows: 2, placeholder: "Message structured session…" });
    this.structuredInput.set_auto_grow(2, 6);
    this.structuredInput.on("paste_other", (_, cx) => {
      if (this.mode === "structured" && !off()) addFiles(this.structuredFiles(), cx, "paste");
    });
    bindSubmit(this.structuredInput, (cx, text) => {
      if (this.mode === "structured") this.sendStructured(cx, text);
    }, (_, cx) => {
      if (this.mode === "structured") {
        this.ac.sync(this.structuredInput.value(), this.structuredInput.selected_range().end, this.structuredChat?.agent || this.structuredAgent);
        cx.notify();
      }
    });
  }

  structuredFiles() {
    return attachments("panel-structured:" + (this.structuredId || this.structuredAgent + ":" + this.structuredCwd));
  }

  openStructured(cx, id = this.structuredId) {
    if (this.panel.dialogTerminal) return;
    const target = this.target();
    const f = focused();
    this.structuredCwd = this.chat?.cwd || panes().find(p => p.terminal === target?.address)?.cwd || f?.cwd || spaces().find(s => s.id === f?.space)?.folder || this.structuredCwd;
    this.mode = "structured";
    this.structuredId = id || null;
    this.structuredPicker = !id;
    this.structuredChat = id === this.structuredChat?.id ? this.structuredChat : null;
    this.structuredOffset = 0;
    this.structuredError = "";
    this.structuredNext = 0;
    this.structuredEpoch++;
    this.open.clear();
    this.ac.reset();
    this.catalogKey = "";
    this.ensureStructuredInput();
    this.syncStructuredCatalog(cx);
    this.syncStructured(cx);
    cx.notify();
  }

  closeStructured(cx) {
    this.mode = "terminal";
    this.structuredPicker = false;
    this.confirmPromote = false;
    syncQuestions([]);
    this.ac.reset();
    this.catalogKey = "";
    this.next = 0;
    this.tick(cx);
    cx.notify();
  }

  openResumedTerminal(info) {
    const live = findLiveTerminalForSession(terminals(), info);
    if (live) {
      const pane = panes().find(p => p.terminal === live.address);
      if (pane) run("pane.focus", { pane: pane.id });
      return;
    }
    const argv = resumeArgv(info.agent, info.remote);
    if (!argv) return;
    const all = spaces().filter(s => (s.machine ?? null) === (info.machine ?? null));
    const space = all.find(s => s.id === focused()?.space) || all[0];
    const name = String(info.title || AGENT_NAMES[info.agent] || info.agent).replace(/\s+/g, " ").slice(0, 40);
    if (!space) {
      run("space.new", { folder: info.cwd, machine: info.machine ?? "", tab: name, argv });
      return;
    }
    run("tab.new", { space: space.id, folder: info.cwd, name, argv });
    run("space.select", { id: space.id });
  }

  handoffStructuredToTerminal(cx) {
    const d = this.structuredChat;
    if (!canHandoffToTerminal(d) || this.structuredBusy) return;
    this.structuredAction(cx,
      m => m.releaseToTerminal({ mode: "structured", id: this.structuredId, rev: d.rev }),
      (info, spawnCx) => {
        this.openResumedTerminal(info);
        this.closeStructured(spawnCx);
        this.choose("terminal", false);
      },
    );
  }

  promoteToStructured(cx) {
    const target = this.target();
    if (this.panel.dialogTerminal || !canPromoteToStructured(target)) return;
    this.confirmPromote = false;
    this.sendError = "";
    const cwd = this.chat?.cwd || panes().find(p => p.terminal === target.address)?.cwd || focused()?.cwd || "";
    const tabSpace = spaces().find(s => s.tabs?.some(t =>
      t.terminals?.some(x => x.terminal === target.address) ||
      panes().some(p => p.terminal === target.address && p.tab === t.id)
    ))?.id || focused()?.space;
    const title = String(this.chat?.title || target.a.program?.name || target.agent).slice(0, 90);
    const tabName = String(this.chat?.title || target.a.program?.name || AGENT_NAMES[target.agent] || target.agent).replace(/\s+/g, " ").slice(0, 40);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const live = await exec("hc", ["get", target.address], { timeout: 6000 });
        const current = !live.code && JSON.parse(live.stdout);
        if (!current || !matchesTerminal(target, current) || !["idle", "done"].includes(current.status?.state)) {
          throw Error("This agent is busy or changed. Wait until it is idle before moving to Structured.");
        }
        const id = await this.managerFor(cx).attachFromTerminal({
          agent: target.agent,
          remote: target.id,
          cwd,
          machine: target.machine ?? null,
          space: tabSpace,
          title,
        });
        const killed = await exec("hc", ["kill", target.address], { timeout: 8000 });
        if (killed.code !== 0) throw Error("Could not stop the terminal CLI. Check the terminal.");
        for (let i = 0; i < 10; i++) {
          await cx.sleep(150);
          const check = await exec("hc", ["get", target.address], { timeout: 4000 }).catch(() => null);
          const info = check && !check.code ? JSON.parse(check.stdout) : null;
          if (!info || info.state !== "live") break;
        }
        if (this.panel.source === "tab" && tabSpace) {
          run("tab.new", { space: tabSpace, name: tabName, mod: "agent-chat", props: { part: "standalone", chatId: id } });
          return;
        }
        this.openStructured(cx, id);
        if (this.panel.stack && find(layout(), this.panel.stack)?.active !== this.panel.stack + "-chat") {
          run("layout.select", { stack: this.panel.stack, child: this.panel.stack + "-chat" });
        }
        await cx.sleep(300);
        if (this.mode === "structured" && this.panel.stack && find(layout(), this.panel.stack)?.active !== this.panel.stack + "-chat") {
          run("layout.select", { stack: this.panel.stack, child: this.panel.stack + "-chat" });
        }
      } catch (e) {
        this.sendError = String(e.message || e);
        cx.notify();
      }
    });
  }

  selectStructured(id, cx) {
    this.structuredId = id || null;
    this.structuredPicker = !id;
    this.structuredChat = null;
    this.structuredOffset = 0;
    this.structuredError = "";
    this.structuredNext = 0;
    this.structuredEpoch++;
    this.open.clear();
    syncQuestions([]);
    this.ac.reset();
    this.catalogKey = "";
    this.syncStructuredCatalog(cx);
    this.syncStructured(cx);
    cx.notify();
  }

  syncStructuredCatalog(cx) {
    if (checking()) return;
    const agent = this.structuredChat?.agent || this.structuredAgent;
    const machine = this.structuredId ? (this.structuredChat?.machine || "") : "";
    const cwd = this.structuredChat?.cwd || this.structuredCwd || "";
    const catalogKey = "s:" + agent + "\0" + machine + "\0" + cwd;
    if (catalogKey === this.catalogKey) return;
    this.catalogKey = catalogKey;
    cx.spawn(async cx => {
      const items = await fetchCatalog(exec, { agent, cwd, machine });
      if (this.catalogKey !== catalogKey) return;
      this.diskCatalog = items;
      this.refreshAutocomplete();
      cx.notify();
    });
  }

  syncStructured(cx) {
    if (this.structuredPolling || this.structuredBusy || checking() || off()) return;
    this.structuredPolling = true;
    const epoch = this.structuredEpoch;
    const id = this.structuredId, rev = this.structuredChat?.rev, offset = this.structuredOffset;
    cx.spawn(async cx => {
      try {
        const manager = this.managerFor(cx);
        const { rows, session } = await manager.load({ mode: "structured", id, rev, offset });
        if (epoch !== this.structuredEpoch || this.mode !== "structured") return;
        const redraw = session || this.structuredError || JSON.stringify(rows) !== JSON.stringify(this.structuredRows);
        this.structuredRows = rows;
        this.structuredError = "";
        if (id && !rows.some(r => r.id === id)) {
          this.structuredId = null;
          this.structuredChat = null;
          this.structuredPicker = true;
          this.structuredError = "This conversation was removed.";
          cx.notify();
          return;
        }
        if (session) {
          const follow = !this.structuredChat || this.scroll.offset().y + this.scroll.viewport_size().height >= this.scroll.content_size().height - 12;
          syncQuestions(session.requests);
          this.structuredChat = session;
          this.refreshAutocomplete();
          this.syncStructuredCatalog(cx);
          if (follow && !offset && session.items.length) this.scroll.scroll_to_item(session.items.length - 1);
        }
        this.structuredNext = Date.now() + (this.structuredChat && this.structuredChat.state !== "Ready" ? 0 : 1400);
        if (redraw) cx.notify();
      } catch (e) {
        if (epoch !== this.structuredEpoch) return;
        this.structuredError = String(e.message || e);
        this.structuredNext = Date.now() + 5000;
        cx.notify();
      } finally { this.structuredPolling = false; }
    });
  }

  structuredAction(cx, fn, onSuccess, draft) {
    if (this.structuredBusy || off()) return;
    this.structuredBusy = true;
    if (draft) { draft.sending = true; draft.progress = "Sending…"; draft.sentUntil = 0; draft.error = ""; }
    this.structuredError = "";
    this.structuredEpoch++;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await fn(this.managerFor(cx));
        if (draft) draft.files = [];
        onSuccess?.(result, cx);
        if (draft) sentNotice(this.structuredFiles(), cx);
      } catch (e) {
        this.structuredError = String(e.message || e);
      } finally {
        if (draft) draft.sending = false;
        this.structuredBusy = false;
        this.structuredNext = 0;
        cx.notify();
      }
    });
  }

  sendStructured(cx, value) {
    const text = value.trim(), draft = this.structuredFiles();
    if ((!text && !draft.files.length) || draft.loading || draft.sending || this.structuredBusy || (this.structuredId && this.structuredChat?.state !== "Ready")) return;
    if (!this.structuredId && !this.structuredCwd) {
      this.structuredError = "No active workspace folder found.";
      cx.notify();
      return;
    }
    const ctx = {
      mode: "structured",
      id: this.structuredId,
      cwd: this.structuredChat?.cwd || this.structuredCwd,
      space: focused()?.space,
      machine: this.structuredChat?.machine ?? null,
      host: this.structuredChat?.host ?? null,
      agent: this.structuredChat?.agent || this.structuredAgent,
      rev: this.structuredChat?.rev,
    };
    this.structuredAction(cx,
      manager => manager.send(ctx, { text, files: draft.files }),
      res => {
        if (this.structuredInput?.value() === value) { this.structuredInput.set_value(""); this.ac.reset(); }
        this.structuredId = res.id;
        this.structuredPicker = false;
        this.structuredChat = null;
        this.structuredOffset = 0;
      },
      draft,
    );
  }

  tick(cx) {
    const p = this.panel, tree = layout();
    if (!p.dialogTerminal && !visible(tree, p.stack)) {
      this.last = null;
      this.wasVisible = false;
      return;
    }
    const target = this.target();
    const key = target?.key || "";
    if (this.header) {
      const chat = find(tree, p.stack)?.active === p.stack + "-chat";
      if (off() || !target) {
        if (chat) this.choose("terminal", false);
        this.last = null;
      } else if (key !== this.last) {
        this.last = key;
        const saved = shared("agent-chat.remember") !== false && (shared(views) ?? []).find(x => x[0] === key);
        const preferred = saved?.[1] || shared("agent-chat.default." + target.agent);
        this.choose(target.id && preferred === "chat" && target.a.status !== "blocked" ? "chat" : "terminal", false);
      }
      return;
    }
    if (off() || (!p.dialogTerminal && !visible(tree, p.stack + "-chat"))) {
      if (this.wasVisible && this.input) this.input.blur();
      if (this.wasVisible && this.structuredInput) this.structuredInput.blur();
      this.wasVisible = false;
      return;
    }
    if (this.mode === "structured") {
      if (!this.wasVisible) { this.wasVisible = true; this.structuredNext = 0; this.structuredInput?.focus(); }
      if (Date.now() >= (this.structuredNext ?? 0)) this.syncStructured(cx);
      return;
    }
    if (this.key !== key) {
      if (this.input) {
        this.drafts.set(this.key, this.input.value());
        this.input.release();
      }
      this.key = key;
      this.chat = null;
      this.open.clear();
      this.end = null;
      this.pages = [];
      this.error = this.sendError = "";
      this.confirmPromote = false;
      this.ac.reset();
      this.catalogKey = "";
      this.input = TextareaState.new({ value: this.drafts.get(key) || "", rows: 2, placeholder: "Reply to this agent…" });
      this.input.set_auto_grow(2, 6);
      this.input.on("paste_other", (_, cx) => {
        if (key === this.key && !off()) addFiles(attachments(key), cx, "paste");
      });
      bindSubmit(this.input, (cx, text) => {
        if (this.key === key) this.replyToAgent(cx, text);
      }, (_, cx) => {
        if (this.key === key) {
          this.ac.sync(this.input.value(), this.input.selected_range().end, target?.agent);
          cx.notify();
        }
      });
      this.next = 0;
      this.wasVisible = false;
      this.syncCatalog(target, cx);
      cx.notify();
    }
    if (!this.wasVisible) { this.wasVisible = true; this.next = 0; if (target?.id) { this.input.focus(); this.syncCatalog(target, cx); } }
    if (!target?.id || this.loading || Date.now() < this.next) return;
    this.loading = true;
    const end = this.end, rev = this.chat?.rev || "";
    try {
      cx.spawn(async cx => {
        try {
          const file = appHome().replace(/\\/g, "/") + "/mods/agent-chat/helper/live.mjs";
          const r = await exec("node", ["--no-warnings", file, target.agent, target.id, target.machine || "", end == null ? "" : String(end), rev], { timeout: 16000 });
          if (key !== this.key || end !== this.end || this.target()?.key !== key) return;
          if (r.code !== 0) throw Error(r.stderr?.trim().slice(0, 240) || "Could not read this session.");
          const data = JSON.parse(r.stdout);
          if (data.error) throw Error(data.error);
          const redraw = this.error || data.rev !== rev;
          this.error = "";
          if (data.items) {
            const follow = !this.chat || this.scroll.offset().y + this.scroll.viewport_size().height >= this.scroll.content_size().height - 12;
            this.chat = { ...data, items: groupTools(data.items), agent: target.agent };
            this.syncCatalog(target, cx);
            if (follow && data.items.length) this.scroll.scroll_to_item(this.chat.items.length - 1);
          }
          if (redraw) cx.notify();
        } catch (err) {
          if (key === this.key && end === this.end) { this.error = String(err.message || err); cx.notify(); }
        } finally {
          this.loading = false;
          if (key === this.key && end === this.end) this.next = Date.now() + (this.error || window()?.visible === false ? 5000 : target.a.status === "working" ? 1100 : 3000);
        }
      });
    } catch (err) {
      this.loading = false;
      throw err;
    }
  }

  syncCatalog(target, cx) {
    if (!target?.id || checking()) return;
    const cwd = this.chat?.cwd || panes().find(p => p.terminal === target.address)?.cwd || "";
    const catalogKey = target.agent + "\0" + (target.machine || "") + "\0" + cwd;
    if (catalogKey === this.catalogKey) return;
    this.catalogKey = catalogKey;
    cx.spawn(async cx => {
      const items = await fetchCatalog(exec, { agent: target.agent, cwd, machine: target.machine || "" });
      if (this.catalogKey !== catalogKey) return;
      this.diskCatalog = items;
      this.refreshAutocomplete();
      cx.notify();
    });
  }

  replyToAgent(cx, value) {
    const text = value.trim(), target = this.target(), key = this.key;
    const draft = attachments(key);
    if ((!text && !draft.files.length) || draft.loading || draft.sending || this.sending.has(key) || !target?.id || target.key !== key || off()) return;
    const first = !draft.files.length && text.startsWith("/") ? text.split(/\s+/, 1)[0] : "";
    const cli = first ? this.ac.items.find(i => i.trigger === "/" && i.kind === "command" && i.source === "builtin" && "/" + i.name === first) : null;
    draft.sending = true;
    draft.sentUntil = 0;
    draft.progress = "Sending…";
    draft.error = "";
    this.sending.add(key);
    this.sendError = "";
    cx.notify();
    cx.spawn(async cx => {
      let problem, queued = false;
      try {
        const guarded = (program, args, opts) => {
          if (!canSubmit(target, this.target()) || off() || this.closed || (!this.panel.dialogTerminal && !visible(layout(), this.panel.stack + "-chat"))) {
            throw Error("The session changed. Check the terminal before sending.");
          }
          return exec(program, args, opts);
        };
        let cursor = "";
        const receipt = async () => {
          const file = appHome().replace(/\\/g, "/") + "/mods/agent-chat/helper/live.mjs";
          const r = await guarded("node", ["--no-warnings", file, target.agent, target.id, target.machine || "", "receipt", cursor], { timeout: 16000 });
          if (r.code) return null;
          const data = JSON.parse(r.stdout);
          if (data?.cursor) cursor = data.cursor;
          return Number.isInteger(data?.count) ? data : null;
        };
        const verify = async () => {
          const live = await guarded("hc", ["get", target.address], { timeout: 6000 });
          const current = !live.code && JSON.parse(live.stdout);
          if (!current || !matchesTerminal(target, current)) {
            throw Error("This agent is unavailable or waiting for input. Check the terminal.");
          }
          return current;
        };
        const progress = label => { draft.progress = label; cx.notify(); };
        const body = !draft.files.length ? text : await deliver(guarded, target, text, draft.files, verify,
          (i, count) => progress("Uploading " + i + " of " + count + "…"));
        progress("Sending…");
        problem = await sendCommand(guarded, target.a, body, {
          verify, receipt, early: !target.machine, cliCommand: Boolean(cli), queued: () => { queued = true; }, sleep: ms => cx.sleep(ms), confirming: () => progress("Confirming delivery…"),
        });
      } catch (e) { problem = String(e.message || e); }
      draft.sending = false;
      if (!problem) { draft.files = []; sentNotice(draft, cx, queued); }
      this.sending.delete(key);
      if (!problem && this.drafts.get(key)?.trim() === text) this.drafts.delete(key);
      if (this.key === key) {
        this.sendError = problem;
        if (!problem && this.input.value() === value) { this.input.set_value(""); this.ac.reset(); }
        if (!problem && this.end != null) this.loadPage(null, cx);
        if (!problem && cli?.interactive) this.choose("terminal", false);
        this.next = 0;
      }
      cx.notify();
    });
  }

  loadPage(end, cx) {
    this.end = end;
    this.chat = null;
    this.next = 0;
    if (end == null) this.pages = [];
    this.tick(cx);
    cx.notify();
  }

  entry(t, item, agent) {
    return renderEntry(t, item, {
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

  renderStructured(t, target) {
    const d = this.structuredChat, request = d?.requests?.[0];
    const draft = this.structuredFiles();
    const active = d && d.state !== "Ready";
    const showList = this.structuredPicker || !this.structuredId;
    return v_flex().size_full().min_w(0).min_h(0).bg(t.surface).text_color(t.foreground).p(12).gap(10).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.ac?.isOpen()) {
          cx.stop_propagation();
          this.ac.dismiss();
          cx.notify();
        }
      })
      .on_size_change((size, cx) => {
        const width = size.width / settings().zoom;
        if (this.width !== width) { this.width = width; cx.notify(); }
      })
      .child(row()
        .child(div().px(6).py(2).rounded(5).bg(t.raised).text_size(11).font_semibold().text_color(t.accent).child("Structured"))
        .child(button(t, "s-chats", showList && this.structuredId ? "Hide list" : "Chats", cx => {
          this.structuredPicker = !showList;
          cx.notify();
        }))
        .child(title(d ? (d.model || AGENT_NAMES[d.agent] || d.agent) : "New structured chat", t.muted))
        .when(!!d, e => e.child(div().text_size(11).text_color(request ? t.ansi3 : t.accent)
          .child(request ? (request.kind === "question" ? "Question" : "Approval") : d.state)))
        .when(!showList && canHandoffToTerminal(d), e => e.child(button(t, "s-handoff", "Open in Terminal", cx => this.handoffStructuredToTerminal(cx))))
        .when(!!target?.id, e => e.child(button(t, "s-back", "Terminal session", cx => this.closeStructured(cx)))))
      .when(!!this.structuredError, e => e.child(div().text_color(t.ansi3).child(this.structuredError)))
      .when(showList, e => e.child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().gap(8)
        .child(div().font_semibold().text_size(12).text_color(t.muted).child("NEW STRUCTURED SESSION"))
        .child(row().flex_wrap().children(ALL_AGENTS.map(a => actionButton(t, "sa-" + a, AGENT_NAMES[a], cx => {
          this.structuredAgent = a;
          this.structuredId = null;
          this.structuredChat = null;
          this.catalogKey = "";
          this.syncStructuredCatalog(cx);
          cx.notify();
        }, !this.structuredId && this.structuredAgent === a))))
        .child(div().text_size(11).text_color(t.muted).truncate().child(this.structuredCwd || "No folder selected"))
        .child(div().pt(6).font_semibold().text_size(12).text_color(t.muted).child("RECENT CHATS"))
        .when(!this.structuredRows.length, list => list.child(div().text_size(12).text_color(t.dim).child("No structured chats yet")))
        .children(this.structuredRows.slice(0, 20).map(r => row().id("sr-" + r.id).p(8).rounded(7).bg(t.background).cursor_pointer()
          .hover(s => s.bg(t.raised))
          .on_click((_, cx) => this.selectStructured(r.id, cx))
          .child(agentIcon(t, r.agent))
          .child(title(r.title, t.foreground))
          .child(div().text_size(11).text_color(t.dim).child(folder(r.cwd) || ""))
          .child(div().text_size(11).text_color(r.state === "Ready" ? t.dim : t.accent).child(r.state))))))
      .when(!showList, e => e.child(v_flex().id("live-s-" + this.structuredId + "-" + this.structuredOffset).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).gap(8)
        .when(!d, list => list.child("Loading…"))
        .when(!!d && !d.items.length, list => list.child("Waiting for the first message…"))
        .children((d?.items ?? []).map(i => this.entry(t, i, d.agent)))))
      .when(Boolean(request) && !showList, e => e.child(renderRequestBanner(t, request, {
        onAllow: cx => this.structuredAction(cx, m => m.answer({ mode: "structured", id: this.structuredId }, { request: request.id, allow: true })),
        onDecline: cx => this.structuredAction(cx, m => m.answer({ mode: "structured", id: this.structuredId }, { request: request.id, allow: false, ...(request.kind === "question" ? { answers: null } : {}) })),
        onSubmitAnswers: (answers, cx) => this.structuredAction(cx, m => m.answer({ mode: "structured", id: this.structuredId }, { request: request.id, answers })),
        onStop: cx => this.structuredAction(cx, m => m.stop({ mode: "structured", id: this.structuredId, turn: d.turn })),
      })))
      .when(!request && this.structuredInput && (!showList || !this.structuredId), e => e.child(renderComposer(t, {
        id: "structured-reply",
        input: this.structuredInput,
        draft,
        ac: this.ac,
        machine: this.structuredChat?.machine ?? null,
        busy: draft.sending,
        active,
        hint: "Shift+Enter for a new line",
        onSubmit: cx => this.sendStructured(cx, this.structuredInput.value()),
        onStop: cx => this.structuredAction(cx, m => m.stop({ mode: "structured", id: this.structuredId, turn: d.turn })),
        onPickAc: (item, cx) => { this.ac.accept(this.structuredInput, item); this.structuredInput.focus(); cx.notify(); },
        onAcComplete: cx => { if (this.ac.accept(this.structuredInput)) cx.notify(); },
        onAcPrev: cx => { if (this.ac.move(-1)) cx.notify(); },
        onAcNext: cx => { if (this.ac.move(1)) cx.notify(); },
        onAcClose: cx => { if (this.ac.dismiss()) cx.notify(); },
      })));
  }

  render(cx) {
    const p = this.panel;
    if (!p?.stack) return super.render(cx);
    const t = theme(), target = this.target();
    const active = find(layout(), p.stack)?.active === p.stack + "-chat";
    if (this.header) {
      const info = target ? [target.a.program?.name || target.a.app, target.address, target.a.status].join("  ·  ") : "Terminal";
      return row().size_full().px(8).bg(t.chrome).border_b(1).border_color(t.border).text_size(12)
        .child(title(info, t.muted))
        .when(!!target && !off(), e => e.child(viewSwitch(t, active, mode => this.choose(mode))))
        .when(!!p.close, e => e.child(button(t, "close", "×", () => run("layout.hide", { id: p.close }))));
    }
    if (this.mode === "structured" && !p.dialogTerminal && !off()) return this.renderStructured(t, target);
    const root = v_flex().size_full().min_w(0).min_h(0).bg(t.surface).text_color(t.foreground).p(12).gap(10).text_size(13);
    if (off() || !target?.id) return root.child(div().child("No linked session. Check Agent Resume in the terminal."))
      .child(row()
        .child(button(t, "back", "Return to terminal", () => this.choose("terminal")))
        .when(!off() && !p.dialogTerminal, e => e.child(button(t, "open-structured", "Structured", cx => this.openStructured(cx)))));
    if (target.key !== this.key || !this.input) return root.child("Opening conversation…");
    const d = this.chat, draft = attachments(this.key), busy = draft.sending;
    return root
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.ac?.isOpen()) {
          cx.stop_propagation();
          this.ac.dismiss();
          cx.notify();
          return;
        }
        if (p.dialogTerminal && e.key === "escape") {
          cx.stop_propagation();
          closeOverlay(p.overlay ?? props()?.overlay);
        }
      })
      .on_size_change((size, cx) => {
        const width = size.width / settings().zoom;
        if (this.width !== width) { this.width = width; cx.notify(); }
      })
      .when(!!d, e => e.child(row()
        .when(d.first > 0, bar => bar.child(button(t, "earlier", "Earlier", cx => { this.pages.push(this.end); this.loadPage(d.first, cx); })))
        .child(title(d.model || "Conversation", t.muted))
        .when(!p.dialogTerminal && canPromoteToStructured(target), bar => bar.child(button(t, "promote", "Move to Structured", cx => { this.confirmPromote = !this.confirmPromote; cx.notify(); })))
        .when(!p.dialogTerminal, bar => bar.child(button(t, "open-structured", "Structured", cx => this.openStructured(cx))))
        .when(this.end != null, bar => bar.child(button(t, "next", "Newer", cx => this.loadPage(this.pages.pop() ?? null, cx)))
          .child(button(t, "latest", "Latest", cx => this.loadPage(null, cx))))))
      .when(this.confirmPromote && !p.dialogTerminal, e => e.child(row().px(10).py(8).rounded(7).bg(t.background).border_1().border_color(t.accent)
        .child(title("Stop this idle CLI and continue in Structured mode?", t.foreground))
        .child(button(t, "promote-confirm", "Stop CLI & move", cx => this.promoteToStructured(cx), true))
        .child(button(t, "promote-cancel", "Cancel", cx => { this.confirmPromote = false; cx.notify(); }))))
      .when(!!this.error, e => e.child(div().text_color(t.ansi3).child(this.error)))
      .child(v_flex().id("live-" + target.id + "-" + this.end).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).gap(8)
        .when(!d && !this.error, e => e.child("Reading session…"))
        .when(!!d && !d.items.length, e => e.child("Waiting for the first message…"))
        .children((d?.items ?? []).map(i => this.entry(t, i, target.agent))))
      .when(!!this.sendError, e => e.child(div().text_color(t.ansi3).child(this.sendError)))
      .when(!canSubmit(target, target), e => e.child(button(t, "answer", "Continue in Terminal", () => this.choose("terminal"), true)))
      .when(canSubmit(target, target), e => e.child(renderComposer(t, {
        id: "reply-area",
        input: this.input,
        draft,
        ac: this.ac,
        machine: target.machine,
        busy,
        hint: "Shift+Enter for a new line",
        onSubmit: cx => this.replyToAgent(cx, this.input.value()),
        onPickAc: (item, cx) => { this.ac.accept(this.input, item); this.input.focus(); cx.notify(); },
        onAcComplete: cx => { if (this.ac.accept(this.input)) cx.notify(); },
        onAcPrev: cx => { if (this.ac.move(-1)) cx.notify(); },
        onAcNext: cx => { if (this.ac.move(1)) cx.notify(); },
        onAcClose: cx => { if (this.ac.dismiss()) cx.notify(); },
      })));
  }
}
