import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay as show, closeOverlay, props, shared, setShared, run, settings, theme } from "herdr";

// Herdr gives each mod its own module tree. Sync this file with tools/sync-core-client.mjs.
const supported = new Set([
  "agent-cards", "agent-resume", "agent-wall", "automations", "ci-dash", "daily-log", "db-client",
  "files-md", "files-md-menu", "git-client", "git-dash", "github-clone", "handoff", "image-viewer",
  "issues", "kanban", "keybinds", "mods-hub", "pilot", "power-dock", "powermods-core", "prs",
  "quick-actions", "repo-launcher", "session-hub", "skill-bundles", "space-deck", "spec-board",
  "tab-namer", "tokenhound", "visual-review",
]);
const panelKey = "kanban.panelDialog";

export function openPanelDialog(content, header, fallback) {
  if (!supported.has(content.mod)) return show(fallback);
  const { width, height } = fallback;
  return openOverlay({ mod: content.mod, kind: "dialog", width, height,
    props: { ...content.props, modal: true, panelHeader: content.mod === "pilot" ? null : header } });
}

export function openOverlay(spec) {
  if (spec.kind !== "dialog" || !spec.mod || !supported.has(spec.mod)) return show(spec);
  const { width, height, modal } = spec;
  return show({ ...spec, frame: "none", width: 1, height: 1,
    props: { ...spec.props, dialogFrame: { width, height, modal } } });
}

function panelHeader(h, t, id) {
  const button = (key, label, tip, click) => div().id("frame-" + key).h(26).px(8).flex().items_center()
    .rounded(6).cursor_pointer().tooltip(tip).hover(s => s.bg(t.hover)).on_click(click).child(label);
  const icon = name => svg("mods/" + h.owner + "/" + name + ".svg").size(14).text_color(t.muted);
  const send = action => run(h.owner + ".frame-" + action);
  const tabs = h.git?.children ?? h.tabs ?? [];
  return h_flex().h(36).w_full().flex_none().items_center().px(10).gap(4).bg(t.chrome)
    .border_b(1).border_color(t.border).text_size(13).text_color(t.foreground)
    .when(Boolean(h.icon), e => e.child(h.icon.endsWith(".svg") ? svg(h.icon).size(14).text_color(t.accent) : image(h.icon).size(14)))
    .child(div().flex_1().min_w(0).truncate().font_bold().child(h.label))
    .when(Boolean(h.space), e => e.child(div().max_w(260).truncate().text_color(t.muted).child(h.space)))
    .children(tabs.length < 2 ? [] : tabs.map((tab, i) => button("tab-" + i, tab.title ?? tab.id, tab.title ?? tab.id,
      () => { if (tab.id !== h.active) {
        if (h.owner === "agent-wall") run("agent-wall.panel-" + tab.id);
        else send("tab-" + i);
      } }).when(tab.id === h.active, e => e.bg(t.selected))))
    .when(h.dock, e => e.child(button("dock", icon("power-dock"), h.toDock, () => send("dock"))))
    .when(Boolean(h.toSide), e => e.child(button("side", icon(h.tab ? "open" : "panel"), h.toSide, () => send("side"))))
    .child(button("close", icon("close"), "Close (Esc)", () => closeOverlay(id)));
}

const pixels = (value, extent) => value <= 1 ? extent * value : value;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)));

export function withDialog(Base, mod, defaults) {
  return class extends Base {
    render(cx) {
      const body = super.render(cx);
      const p = props() ?? {};
      if (!p.overlay) return body;
      const spec = p.dialogFrame ?? (p.place === "window" ? null : defaults);
      if (!spec || !body) return body;
      const h = p.panelHeader;
      const type = h ? "panel-" + h.panel : p.dialog ?? (p.role === "dialog" ? p.action?.type : p.role) ?? p.part ?? (p.confirm ? "confirm" : "main");
      const key = mod === "pilot" ? "pilot.dialogSize" : mod + ".dialogSize." + type;
      const state = this.resizeState ??= { overlay: p.overlay, panel: Boolean(h || p.modal) };
      const t = theme(), zoom = settings().zoom || 1;
      const area = state.area ?? { width: 1200, height: 800 };
      const w = pixels(spec.width ?? 640, area.width), height = pixels(spec.height ?? 320, area.height);
      const fit = (x, y) => ({
        width: clamp(x, defaults?.minWidth ?? Math.min(560, w), area.width),
        height: clamp(y, defaults?.minHeight ?? Math.min(340, height), area.height),
      });
      const saved = state.size ?? shared(key);
      const size = fit(saved?.width || w, saved?.height || height);
      if (this.dialogContentHeight) {
        size.height = Math.min(size.height, this.dialogContentHeight(size.width - 2) + 2);
      }
      const finish = () => {
        if (state.drag && state.size) setShared(key, state.size);
        state.drag = null;
      };
      const blocked = mod === "pilot" && Boolean(this.picker);
      return div().id("dialog-backdrop").size_full().flex().items_center().justify_center()
        .on_size_change((s, ctx) => {
          state.area = { width: s.width / zoom, height: s.height / zoom };
          ctx.notify();
        })
        .on_mouse_down("left", (event) => {
          const b = event.bounds, pos = event.position;
          if (!b || spec.modal || blocked || state.drag) return;
          if (Math.abs(pos.x - b.x - b.width / 2) > size.width * zoom / 2 ||
              Math.abs(pos.y - b.y - b.height / 2) > size.height * zoom / 2) closeOverlay(p.overlay);
        })
        .on_mouse_move((event, ctx) => {
          const start = state.drag;
          if (!start) return;
          if (event.pressed_button !== "left") return finish();
          // The opposite edge travels the same distance because the frame stays centered.
          state.size = fit(start.width + 2 * (event.position.x - start.x) / zoom,
            start.height + 2 * (event.position.y - start.y) / zoom);
          ctx.notify();
        })
        .on_mouse_up("left", finish)
        .child(v_flex().id("dialog-frame").relative().w(size.width).h(size.height).rounded(10).overflow_hidden()
          .border_1().border_color(t.border).bg(t.background)
          .when(Boolean(h), e => e.child(panelHeader(h, t, p.overlay)))
          .child(div().flex_1().min_h(0).w_full().overflow_hidden().child(body))
          .when(!blocked, e => e.child(div().id("dialog-resize").absolute().bottom(0).right(0)
            .size(22).cursor_nwse_resize().text_color(t.muted).hover(s => s.text_color(t.accent))
            .tooltip("Drag to resize").on_mouse_down("left", (event, ctx) => {
              ctx.stop_propagation();
              state.drag = { ...event.position, ...size };
            }).child(svg("mods/" + mod + "/resize.svg").size(22)))));
    }

    close(...args) {
      const state = this.resizeState;
      if (state?.panel) {
        globalThis.__kanbanPanelDialogs?.delete(state.overlay);
        if (shared(panelKey)?.id === state.overlay) setShared(panelKey, null);
      }
      if (super.close) return super.close(...args);
    }
  };
}
// Native terminals must stay in a Herdr layout. Reopen only the layout at the
// selected size, pointing at the same running terminal.
function terminalSize(mod) {
  const step = shared(mod + ".terminalSizeStep") ?? 0;
  return { width: (72 + step * 6) / 100, height: (82 + step * 4) / 100 };
}

export function showTerminalDialog(mod, title) {
  const { overlay, ...data } = title;
  const id = show({
    kind: "dialog", ...terminalSize(mod),
    layout: { type: "column", background: "background", children: [
      { id: mod + "-dialog-title", type: "block", size: { px: 36 }, content: { mod, props: data } },
      { id: mod + "-dialog-terminal", type: "block", content: data.content ?? { terminal: data.terminal } },
    ] },
  });
  setShared(mod + ".agentDialog", { id, terminal: data.terminal, title: data });
}

export function terminalSizeButtons(mod, title, t) {
  const step = shared(mod + ".terminalSizeStep") ?? 0;
  const button = (delta, text, tip) => div().id("terminal-size-" + delta).size(26).rounded(6)
    .flex().items_center().justify_center().text_color(t.muted).text_size(16).tooltip(tip)
    .when(Math.abs(step + delta) > 4, e => e.opacity(0.4))
    .when(Math.abs(step + delta) <= 4, e => e.cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => {
      setShared(mod + ".terminalSizeStep", step + delta);
      closeOverlay(props().overlay);
      showTerminalDialog(mod, title);
    })).child(text);
  return h_flex().flex_none().child(button(-1, "−", "Shrink dialog")).child(button(1, "+", "Enlarge dialog"));
}
