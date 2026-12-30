import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../client/resizable-dialog.js", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "").replaceAll("export function ", "function ");

function harness() {
  const store = new Map(), elements = new Map(), closed = [], commands = [];
  const opened = [];
  const p = { overlay: "overlay-12" };
  const element = () => {
    const values = {};
    const node = new Proxy(values, {
      get(target, key) {
        if (key === "values") return target;
        return (...args) => {
          if (key === "when" && args[0]) args[1](node);
          if (key === "id") elements.set(args[0], values);
          target[key] = args.at(-1);
          return node;
        };
      },
    });
    return node;
  };
  const api = { div: element, svg: element, v_flex: element, h_flex: element,
    show: spec => { opened.push(spec); return spec; }, props: () => p, shared: key => store.get(key), setShared: (k, v) => store.set(k, v),
    closeOverlay: id => closed.push(id), settings: () => ({ zoom: 0.8 }), theme: () => ({}), run: c => commands.push(c) };
  const mod = Function(...Object.keys(api), source + "\nreturn { withDialog, openOverlay, openPanelDialog, terminalSizeButtons };")(...Object.values(api));
  class Base { render() { return "content"; } }
  const mount = (name, defaults) => new (mod.withDialog(Base, name, defaults))();
  return { ...mod, opened, mount, store, elements, closed, commands, p };
}

test("only supported mod dialogs get a full overlay and preserve their requested dimensions", () => {
  const { openOverlay, openPanelDialog } = harness();
  for (const spec of [{ kind: "popup", mod: "issues" }, { kind: "window", mod: "db-client" },
    { kind: "dialog", layout: {} }, { kind: "dialog", mod: "external" }]) assert.equal(openOverlay(spec), spec);
  const dialog = openOverlay({ kind: "dialog", mod: "issues", width: 0.62, height: 600, props: { dialog: "page" } });
  assert.equal(dialog.width, 1);
  assert.equal(dialog.props.dialogFrame.width, 0.62);
  assert.equal(dialog.props.dialog, "page");
  const fallback = { layout: {}, width: 0.82 };
  assert.equal(openPanelDialog({ mod: "third-party" }, {}, fallback), fallback);
});

test("a centered drag compensates for zoom, persists on release and fits smaller windows", () => {
  const { p, elements, store, mount } = harness();
  const cx = { notify() {}, stop_propagation() {} };
  p.dialogFrame = { width: 0.5, height: 0.75 };
  p.dialog = "page";
  const view = mount("issues");
  const render = () => { view.render(cx); return elements.get("dialog-frame"); };
  render();
  const area = elements.get("dialog-backdrop");
  area.on_size_change({ width: 1600, height: 800 }, cx);
  assert.equal(render().w, 1000);
  elements.get("dialog-resize").on_mouse_down({ position: { x: 200, y: 200 } }, cx);
  area.on_mouse_move({ pressed_button: "left", position: { x: 240, y: 160 } }, cx);
  assert.equal(render().h, 650);
  assert.equal(store.size, 0);
  area.on_mouse_up();
  assert.deepEqual(store.get("issues.dialogSize.page"), { width: 1100, height: 650 });
  mount("issues").render(cx);
  assert.equal(elements.get("dialog-frame").w, 1100);
  area.on_size_change({ width: 320, height: 240 }, cx);
  assert.equal(render().w, 400);
  p.dialog = "agent";
  mount("issues").render(cx);
  assert.equal(elements.get("dialog-frame").w, 600);
});

test("direct opens use defaults with opaque overlay ids and leave window and panel copies alone", () => {
  const { p, mount, elements } = harness();
  const view = mount("db-client", { width: 900, height: 700 });
  view.render();
  assert.equal(elements.get("dialog-frame").w, 900);
  p.place = "window";
  assert.equal(view.render(), "content");
  delete p.overlay;
  assert.equal(view.render(), "content");
});

test("dock controls select tabs and closing an old panel preserves the new panel", () => {
  const { p, mount, openPanelDialog, elements, commands, store } = harness();
  Object.assign(p, openPanelDialog({ mod: "git-client" }, { owner: "tabs-dock", panel: "changes",
    active: "changes", git: { children: [{ id: "changes" }, { id: "repos" }] } }, { width: 0.9, height: 0.9 }).props);
  const view = mount("git-client");
  view.render();
  elements.get("frame-tab-1").on_click();
  assert.deepEqual(commands, ["tabs-dock.frame-tab-1"]);
  store.set("kanban.panelDialog", { id: "another" });
  view.close();
  assert.equal(store.get("kanban.panelDialog").id, "another");
});

test("terminal sizing keeps the same terminal and replaces only its layout", () => {
  const { terminalSizeButtons, elements, closed, opened, p } = harness();
  terminalSizeButtons("kanban", { ...p, part: "agent-title", terminal: "t3" }, {});
  elements.get("terminal-size-1").on_click();
  assert.deepEqual(closed, [p.overlay]);
  assert.equal(opened[0].width, 0.78);
  assert.equal(opened[0].layout.children[1].content.terminal, "t3");
  assert.equal(opened[0].layout.children[0].content.props.overlay, undefined);
});

test("terminal sizing keeps other content, such as the chat of the same terminal", () => {
  const { terminalSizeButtons, elements, opened, store } = harness();
  const content = { mod: "agent-chat", props: { dialogTerminal: "t3" } };
  terminalSizeButtons("agent-wall", { part: "title", terminal: "t3", chat: true, content }, {});
  elements.get("terminal-size-1").on_click();
  assert.deepEqual(opened[0].layout.children[1].content, content);
  assert.equal(store.get("agent-wall.agentDialog").title.chat, true);
});
