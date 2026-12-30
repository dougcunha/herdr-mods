import { randomUUID } from "node:crypto";
import { provider } from "./providers.mjs";

const clip = text => text.length > 48000 ? text.slice(0, 48000) + "\n… (truncated)" : text;
export class Session {
  constructor(data, changed, make = provider) {
    this.data = data;
    this.changed = changed;
    this.make = make;
    this.pending = new Map();
    this.generation = 0;
    this.active = false;
  }
  update(item) {
    this.data.updated = Date.now();
    this.data.rev++;
    this.changed(this.data, item);
  }
  add(kind, text, extra = {}) {
    const item = { id: randomUUID(), index: this.data.items.length, kind, text, ...extra };
    this.data.items.push(item);
    this.update(item);
    return item;
  }
  finish(reason) {
    if (!this.active) return;
    clearTimeout(this.guard);
    this.active = false;
    this.pending.clear();
    for (const item of this.parts.values()) {
      if (["running", "inProgress", "pending", "in_progress"].includes(item.status)) {
        item.status = reason ? "stopped" : "finished";
        this.update(item);
      }
    }
    this.data.requests = [];
    this.data.state = "Ready";
    if (reason) this.add("notice", String(reason));
    this.update();
  }
  disconnect(reason) {
    this.generation++;
    this.driver?.close();
    this.driver = null;
    this.finish(reason);
  }
  createDriver() {
    const gen = ++this.generation, d = this.data, self = this;
    const live = () => gen === this.generation && this.active;
    return this.make({
      agent: d.agent, cwd: d.cwd, host: d.host, get remote() { return d.remote; },
      identify: id => { if (live() && id && d.remote !== id) { d.remote = id; this.update(); } },
      info: fields => {
        if (!live()) return;
        for (const [k, v] of Object.entries(fields)) {
          if (v != null && d[k] !== v) { d[k] = v; this.update(); }
        }
      },
      streaming: () => live() && d.state === "Working",
      fail: e => { if (gen === this.generation) this.disconnect(d.state === "Stopping" ? "Interrupted" : e.message); },
      done: reason => { if (live()) this.finish(d.state === "Stopping" ? "Interrupted" : reason); },
      note: text => { if (live()) this.add("notice", text); },
      text(key, text, replace = false) {
        if (!live() || !text) return;
        const id = "text:" + key, item = self.parts.get(id);
        if (!item) self.parts.set(id, self.add("reply", text));
        else { item.text = replace ? text : item.text + text; self.update(item); }
      },
      tool(key, title, text, status) {
        if (!live()) return;
        const id = "tool:" + key, item = self.parts.get(id);
        if (!item) self.parts.set(id, self.add("tool", clip(text), { title: title || "Tool", status }));
        else {
          item.title = title || item.title;
          item.status = status;
          if (text && text !== item.text) {
            if (!item.input && item.text && item.status !== "running") item.input = item.text;
            item.text = clip(text);
          }
          self.update(item);
        }
      },
      ask(title, detail, respond) {
        if (!live() || d.state === "Stopping") return respond(false);
        if (detail.length > 48000) {
          self.add("notice", "Request too long to review safely. Declined.");
          return respond(false);
        }
        const id = randomUUID();
        self.pending.set(id, { kind: "approval", respond });
        d.requests.push({ id, kind: "approval", title, detail });
        self.update();
        return id;
      },
      askQuestion(questions, respond) {
        if (!live() || d.state === "Stopping" || !Array.isArray(questions) || !questions.length) {
          respond(null);
          return null;
        }
        const id = randomUUID();
        self.pending.set(id, { kind: "question", respond });
        d.requests.push({ id, kind: "question", title: questions[0].header || "Question", questions });
        self.update();
        return id;
      },
      commands(list) {
        if (!live() || !Array.isArray(list)) return;
        if (JSON.stringify(d.commands) !== JSON.stringify(list)) {
          d.commands = list;
          self.update();
        }
      },
      revoke(id) {
        if (!live() || !self.pending.delete(id)) return;
        d.requests = d.requests.filter(r => r.id !== id);
        self.update();
      }
    });
  }
  async send(text, images = []) {
    if (this.active) throw new Error("This chat is busy.");
    this.active = true;
    this.data.turn = randomUUID();
    const turn = this.data.turn;
    this.parts = new Map();
    this.data.state = "Starting";
    const display = text || (images.length ? images.map(i => "[" + (i.name || "image") + "]").join(" ") : "");
    this.add("user", display);
    try {
      if (!this.driver) {
        this.driver = this.createDriver();
        await this.driver.init();
      }
      if (this.data.turn !== turn || !this.active || this.data.state !== "Starting") return;
      this.data.state = "Working";
      this.update();
      await this.driver.prompt(text, images);
    } catch (e) { if (this.data.turn === turn) this.disconnect(e.message); }
  }
  answer(id, value) {
    const entry = this.pending.get(id);
    if (this.data.state === "Stopping") throw new Error("The agent is stopping.");
    if (!entry) throw new Error("This request has expired.");
    const req = this.data.requests.find(r => r.id === id);
    this.pending.delete(id);
    this.data.requests = this.data.requests.filter(r => r.id !== id);
    if (entry.kind === "question") {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const parts = [];
        for (const q of req?.questions ?? []) {
          const raw = value[q.id];
          const text = Array.isArray(raw) ? raw.filter(Boolean).join(", ") : String(raw ?? "").trim();
          if (text) parts.push((q.header || q.question) + ": " + text);
        }
        if (parts.length) this.add("notice", "Answered · " + parts.join(" · "));
        entry.respond(value);
      } else {
        this.add("notice", "Question declined.");
        entry.respond(null);
      }
    } else {
      entry.respond(value === true);
    }
    this.update();
  }
  async stop() {
    if (!this.active || this.data.state === "Stopping") return;
    if (this.data.state === "Starting") return this.disconnect("Interrupted");
    const turn = this.data.turn;
    this.data.state = "Stopping";
    this.pending.clear();
    this.data.requests = [];
    this.update();
    this.guard = setTimeout(() => this.disconnect("Interrupted"), 6000);
    try { await this.driver.stop(); } catch { if (this.data.turn === turn) this.disconnect("Interrupted"); }
  }
}
