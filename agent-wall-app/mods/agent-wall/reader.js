// Reads the screens of the agents, as often as each one needs it. No imports, so a plain Node script can test it.
//   working or blocked   every second on this computer, every 5 seconds on another machine
//   any other status     only when the agent changes, and once more after that (the last frame can come late)

export const LOCAL_MS = 1000;
export const REMOTE_MS = 5000;
const SETTLE_MS = 1500;
const RETRY_MS = 5000;
/** The timer is not exact: a read that is due in this many ms counts as due. */
const SLACK = 100;

export class ScreenReader {
  /** `read(address)`: resolves with the text of the screen, rejects when the terminal cannot be read. */
  constructor(read, now = Date.now) {
    this.read = read;
    this.now = now;
    this.entries = new Map(); // address -> { text, failed, busy, at, sig, extra }
  }

  get(address) { return this.entries.get(address) ?? null; }

  /** The agents of `list` ([{ address, status, sig, remote }]) that need a read now. Forgets all others. */
  due(list) {
    const here = new Set(list.map((a) => a.address));
    for (const address of this.entries.keys()) if (!here.has(address)) this.entries.delete(address);
    const now = this.now() + SLACK;
    return list.filter((a) => {
      const e = this.entries.get(a.address);
      if (!e) return true;
      if (e.busy) return false;
      if (e.failed) return now - e.at >= RETRY_MS;
      if (a.status === "working" || a.status === "blocked") return now - e.at >= (a.remote ? REMOTE_MS : LOCAL_MS);
      if (a.watchPicker && now - e.at >= (a.remote ? REMOTE_MS : 3000)) return true;
      return e.sig !== a.sig || (e.extra && now - e.at >= SETTLE_MS);
    });
  }

  /** Reads the agents that are due. Calls `changed()` after each read that gives another text or state. */
  tick(list, changed) {
    return Promise.all(this.due(list).map(async (a) => {
      const e = this.entries.get(a.address) ?? { text: null, failed: false, at: 0, sig: null, extra: false };
      this.entries.set(a.address, e);
      e.extra = e.sig !== a.sig;
      e.sig = a.sig;
      e.busy = true;
      let text = e.text, failed = false;
      try { text = await this.read(a.address); } catch { failed = true; } // keep the last text
      const other = text !== e.text || failed !== e.failed;
      if (text !== e.text) e.revision = (e.revision ?? 0) + 1;
      Object.assign(e, { text, failed, busy: false, at: this.now() });
      if (other && this.entries.get(a.address) === e) changed(a, e);
    }));
  }
}
