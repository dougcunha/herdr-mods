// daily-log: what the person did in a day, for the team's Daily.
//
// The panel rebuilds the day from 2 sources and shows 1 card for each repository:
//   - the agent sessions of Claude Code and Codex (their session files), and
//   - Git: the person's commits of the day and, for today, the uncommitted changes.
// collect.ps1 reads both in 1 run (see its header); model.js groups the result.
// It opens as a Dock panel (dock/panels.json), as its own dialog (mod.open) or as a pane.
//
// Settings (shared, read on every render): "daily-log.ignored" (repositories to leave out) and
// "daily-log.headless" (also show sessions that a mod or an automation started).

import { View, div } from "gpui-kit";
import { theme, props, shared, setShared, panes, exec, appHome, checking, closeOverlay, nextCommand } from "herdr";
import { buildDay, dayStart, shiftDay, base64Utf8, ignoreList } from "./model.js";
import { panelView } from "./view.js";
import { demoData } from "./demo.js";

const MOD = "daily-log";
const KEY_IGNORED = "daily-log.ignored";
const KEY_HEADLESS = "daily-log.headless";
// A copy can stay alive between 2 openings (a Dock panel dialog): today is read again when it is older.
const STALE_MS = 5 * 60000;

// The mods-hub can turn this mod off (shared "herdr-mods.disabled", a list of mod names). Then the mod draws
// nothing and closes its dialog. The bars hide its button.
const kitOff = () => { const v = shared("herdr-mods.disabled"); return Array.isArray(v) && v.includes(MOD); };
const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };
const dialogId = () => props()?.overlay ?? shared("kanban.panelDialog")?.id ?? null;

/** The folders to check on this computer: the repo-launcher repositories and the folders of the open terminals. */
function knownFolders() {
  const out = new Set();
  for (const r of shared("repo-launcher.cache")?.repos ?? []) if (!r?.machine && typeof r?.path === "string") out.add(r.path);
  for (const p of panes() ?? []) if (!p?.machine && typeof p?.cwd === "string" && p.cwd) out.add(p.cwd);
  return [...out];
}

export default class DailyLog extends View {
  init(_props, cx) {
    this.start = dayStart(Date.now());
    this.data = new Map(); // day start → { json, at, error }
    this.loading = new Set(); // day starts being read
    this.open = new Set(); // sessions with their details shown
    this.keys = cx.focus_handle();
    this.demo = false; // example data instead of the real day (daily-log.demo)
    if (checking()) return;
    this.load(cx, this.start);
    // Commands for keys and tests: herdr-app do daily-log.prev | next | today | refresh | demo.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "prev") this.go(-1, cx);
        else if (c === "next") this.go(1, cx);
        else if (c === "today") this.today(cx);
        else if (c === "refresh") this.load(cx, this.start, true);
        else if (c === "demo") this.demo = !this.demo;
        cx.notify();
      }
    });
  }

  isToday() {
    return this.start === dayStart(Date.now());
  }

  go(days, cx) {
    const next = shiftDay(this.start, days);
    if (next > dayStart(Date.now())) return;
    this.start = next;
    this.load(cx, next);
    cx.notify();
  }

  today(cx) {
    this.start = dayStart(Date.now());
    this.load(cx, this.start);
    cx.notify();
  }

  /** Reads a day with collect.ps1, unless it is in memory (force: read it again). */
  load(cx, start, force = false) {
    if (this.loading.has(start) || (!force && this.data.has(start))) return;
    this.loading.add(start);
    const end = shiftDay(start, 1);
    const today = start === dayStart(Date.now());
    const args = [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", `${appHome()}/mods/${MOD}/collect.ps1`,
      "-Start", String(start), "-End", String(end), "-Today", today ? "1" : "0",
      "-Folders", base64Utf8(JSON.stringify(knownFolders())),
    ];
    cx.spawn(async (cx) => {
      let entry;
      try {
        const r = await exec("pwsh", args, { timeout: 180000 });
        const text = (r.stdout ?? "").trim();
        if (!text) throw new Error((r.stderr ?? "").trim().split("\n")[0] || `The collector gave exit code ${r.code} and no output.`);
        entry = { json: JSON.parse(text), at: Date.now(), error: null };
      } catch (e) {
        const old = this.data.get(start);
        entry = { json: old?.json ?? null, at: old?.at ?? null, error: `Could not read the day: ${String(e?.message ?? e)}` };
      }
      this.data.set(start, entry);
      this.loading.delete(start);
      cx.notify();
    });
  }

  toggle(key, cx) {
    if (this.open.has(key)) this.open.delete(key);
    else this.open.add(key);
    cx.notify();
  }

  hide(name) {
    const list = ignoreList(shared(KEY_IGNORED)).map((i) => i.raw);
    if (!list.some((x) => x.toLowerCase() === name.toLowerCase())) setShared(KEY_IGNORED, [...list, name].join(", "));
  }

  unhide(name) {
    const list = ignoreList(shared(KEY_IGNORED)).map((i) => i.raw).filter((x) => x.toLowerCase() !== name.toLowerCase());
    setShared(KEY_IGNORED, list.length ? list.join(", ") : null);
  }

  model() {
    const start = this.start;
    const end = shiftDay(start, 1);
    const isToday = this.isToday();
    const entry = this.demo ? { json: demoData(start), at: Date.now(), error: null } : this.data.get(start);
    const day = entry?.json
      ? buildDay(entry.json, { start, end, today: isToday, ignored: shared(KEY_IGNORED), headless: shared(KEY_HEADLESS) === true })
      : null;
    return {
      start, end, isToday, day,
      loading: !this.demo && this.loading.has(start),
      error: entry?.error ?? null,
      at: entry?.at ?? null,
      open: this.open,
      hidden: ignoreList(shared(KEY_IGNORED)).map((i) => i.raw),
      ui: {
        go: (n, cx) => this.go(n, cx),
        today: (cx) => this.today(cx),
        refresh: (cx) => { this.load(cx, start, true); cx.notify(); },
        toggle: (key, cx) => this.toggle(key, cx),
        hide: (name) => this.hide(name),
        unhide: (name) => this.unhide(name),
        close: () => { const id = dialogId(); if (id) closeOverlay(id); },
      },
    };
  }

  /**
   * In a dialog (its own, or a Dock panel dialog), a click gives the panel the keyboard, so Esc
   * closes the dialog and ← → change the day.
   */
  keysOn(el) {
    return el.track_focus(this.keys)
      .on_mouse_down("left", () => { if (dialogId()) this.keys.focus(); })
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          const id = dialogId();
          if (id) { closeOverlay(id); cx.stop_propagation(); }
        } else if (e.key === "left") { this.go(-1, cx); cx.stop_propagation(); }
        else if (e.key === "right") { this.go(1, cx); cx.stop_propagation(); }
      });
  }

  render(cx) {
    if (kitOff()) return offView();
    // Today goes on: read it again when the data is old (also after midnight, for the new today).
    const now = dayStart(Date.now());
    if (!this.demo && !checking() && this.start === now && !this.loading.has(now)) {
      const entry = this.data.get(now);
      if (!entry || (entry.at && Date.now() - entry.at > STALE_MS)) this.load(cx, now, Boolean(entry));
    }
    return this.keysOn(panelView(theme(), this.model()));
  }
}

