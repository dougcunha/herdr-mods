// The right-click menu of a row of the list (issues and prs): Move (a Jira issue), Open in Jira or on
// GitHub, Send to Pilot, Start agent or Agent review, Copy key or number, Copy branch (a pull request).
// The mod opens itself as this popup with props { dialog: "row", mod, to, key, site, status, url,
// open (its label), copy (the text), copyLabel, branch, jira, agent (its label, or null) }.
// Move opens the Move menu (transition.js). The agent action goes back to the list that opened the
// menu (shared rowAction(mod), with the id `to` of that copy): it has the repository and the page.
// The rows look like the kit's menus (space-deck, files-md-menu). ↑ ↓ move, Enter runs, Esc closes.
// Shared by issues and prs: identical copies.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, notify, setShared } from "herdr";
import { fs, icon, openUrl } from "./links.js";

export const rowAction = (mod) => `${mod}.rowAction`;

export class RowMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(40, () => { try { this.handle.focus(); } catch { /* the pointer still works */ } });
  }

  items() {
    const p = props() ?? {}, close = () => closeOverlay(p.overlay);
    const copy = (text) => (cx) => {
      cx.write_to_clipboard(text);
      notify({ title: `Copied ${text}`, level: "success", timeout: 2000 });
      close();
    };
    return [
      p.jira && { id: "move", label: `Move · ${p.status || "?"}`, icon: "pending", run: () => {
        close();
        openOverlay({ mod: p.mod, kind: "popup", at: this.menuAt ?? p.menuAt, width: 300, props: { dialog: "transition", site: p.site, key: p.key, status: p.status } });
      } },
      p.jira && { id: "version", label: "Fix version…", icon: "version", run: () => {
        close();
        openOverlay({ mod: p.mod, kind: "popup", at: this.menuAt ?? p.menuAt, width: 300, props: { dialog: "field", field: "fixVersions", site: p.site, key: p.key } });
      } },
      p.jira && { id: "components", label: "Components…", icon: "component", run: () => {
        close();
        openOverlay({ mod: p.mod, kind: "popup", at: this.menuAt ?? p.menuAt, width: 300, props: { dialog: "field", field: "components", site: p.site, key: p.key } });
      } },
      p.actions && { id: "actions", label: "Actions…", icon: "zap", run: () => {
        close();
        openOverlay({ mod: p.mod, kind: "popup", at: this.menuAt ?? p.menuAt, width: 340, props: { dialog: "actions", mod: p.mod, ...(p.actionProps ?? {}) } });
      } },
      { id: "open", label: p.open ?? "Open", icon: "external", run: () => { close(); openUrl(p.url); } },
      p.pilot && {
        id: "pilot", label: p.pilot === "active" ? "In Pilot" : "Send to Pilot",
        icon: p.pilot === "active" ? "check" : "plus", disabled: p.pilot === "active",
        run: () => {
          close();
          setShared(rowAction(p.mod), { action: "pilot", to: p.to, site: p.site, key: p.key, at: Date.now() });
        },
      },
      p.agent && { id: "agent", label: p.agent, icon: "bot", run: () => { close(); setShared(rowAction(p.mod), { to: p.to, key: p.key, at: Date.now() }); } },
      { id: "copy", label: p.copyLabel ?? "Copy key", icon: "copy", run: copy(p.copy) },
      p.branch && { id: "branch", label: "Copy branch", icon: "pr", run: copy(p.branch) },
    ].filter(Boolean);
  }

  render() {
    const t = theme(), items = this.items(), p = props() ?? {};
    return v_flex().id("row-menu").track_focus(this.handle).w_full().p(5).bg(t.popover).text_size(fs.meta).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % items.length;
        else if (e.key === "up") this.at = (this.at + items.length - 1) % items.length;
        else if (e.key === "enter") { if (!items[this.at]?.disabled) items[this.at]?.run(cx); return; }
        else if (e.key === "escape") { closeOverlay(p.overlay); return; }
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(3).pb(5).text_size(fs.tiny).text_color(t.dim).truncate().child(p.copy ?? ""))
      .children(items.map((x, n) => h_flex().id(`row-menu-${x.id}`).h(28).px(8).gap(9).rounded(7).items_center()
        .when(n === this.at, (e) => e.bg(t.selected))
        .when(x.disabled, e => e.opacity(0.55).tooltip("Already queued or active in Pilot"))
        .when(!x.disabled, e => e.cursor_pointer().hover(s => s.bg(t.hover))
          .on_mouse_down("left", event => { this.menuAt = event.position; })
          .on_click((_e, cx) => x.run(cx)))
        .child(icon(x.icon, t.muted, 14))
        .child(div().flex_1().min_w(0).truncate().child(x.label))));
  }
}
