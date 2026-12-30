import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome } from "herdr";

const TTL_MS = 60000;
const cache = new Map();
const inflight = new Map();

export async function fetchCatalog(exec, { agent, cwd = "", machine = "" }) {
  if (!agent) return [];
  const key = agent + "\0" + (machine || "") + "\0" + (cwd || "");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.items;
  if (inflight.has(key)) return inflight.get(key);
  const promise = (async () => {
    try {
      const file = appHome().replace(/\\/g, "/") + "/mods/agent-chat/helper/catalog.mjs";
      const r = await exec("node", ["--no-warnings", file, agent, cwd || "", machine || ""], { timeout: 12000 });
      if (r?.code !== 0) return [];
      const data = JSON.parse(r.stdout || "{}");
      const items = Array.isArray(data.items) ? data.items : [];
      cache.set(key, { at: Date.now(), items });
      return items;
    } catch {
      return [];
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

export function autocompleteMenu(t, ac, onPick) {
  return v_flex().w_full().flex_none().rounded(8).bg(t.surface).border_1().border_color(t.border).p(4).gap(2)
    .children(ac.matches.map((item, i) => {
      const active = i === ac.selected;
      const badge = item.interactive ? "terminal" : item.kind;
      return h_flex().id("ac-" + i).w_full().flex_none().items_center().gap(8).px(8).py(5).rounded(6).cursor_pointer()
        .bg(active ? t.raised : t.surface)
        .hover(s => s.bg(t.raised))
        .on_mouse_down("left", (_, cx) => cx.stop_propagation())
        .on_click((_, cx) => onPick(item, cx))
        .child(div().flex_none().font_semibold().text_size(12).text_color(active ? t.accent : t.foreground)
          .child(item.trigger + item.name))
        .when(!!item.hint, e => e.child(div().flex_none().text_size(11).text_color(t.dim).child(item.hint)))
        .when(!!item.description, e => e.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(item.description)))
        .when(!item.description, e => e.child(div().flex_1()))
        .child(div().flex_none().px(5).py(1).rounded(4).bg(t.background).text_size(10).text_color(item.interactive ? t.ansi3 : t.dim).child(badge));
    }))
    .child(div().px(8).pt(2).text_size(11).text_color(t.dim).child("↑↓ navigate · Tab / Enter select · Esc close"));
}
