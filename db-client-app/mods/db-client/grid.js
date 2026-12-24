// The grid of the results and of the table data. It draws only the rows and columns in view.
//
// A source has: columns [{ name, type, pk }], count, row(i) (the values, or null while they load), and optionally
// need(from, to), mark(row, name) ("edited"), rowMark(row) ("new" | "deleted"), order { column: index, desc }.

import { div } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { CLEAR, ico, mono, tint, zoom } from "./ui.js";

export const ROW = 25, HEAD = 28, GUTTER = 50;
const MIN = 48, MAX = 340, CHAR = 7.3;
const isNumber = (type) => /^(tiny|small|big)?int|^(decimal|numeric|real|float|double|money|smallmoney|oid|integer)/i.test(type ?? "");

export const newGrid = () => ({ x: 0, y: 0, w: 0, h: 0, widths: {}, order: null, hidden: new Set(), cell: null, rows: new Set(), anchor: null });

/** The value of a cell on 1 line. */
export const lineOf = (v) => { const s = v && typeof v === "object" ? `${v.cut}…` : String(v); return (s.length > 300 ? `${s.slice(0, 300)}…` : s).replace(/\r?\n/g, " ⏎ ").replace(/\t/g, " "); };
export const isCut = (v) => Boolean(v && typeof v === "object");

/** The indexes of the shown columns, in their order. */
export function shownColumns(g, src) {
  if (!g.order || g.order.length !== src.columns.length) g.order = src.columns.map((_c, i) => i);
  return g.order.filter((i) => !g.hidden.has(i));
}
function widthOf(g, src, i) {
  if (g.widths[i]) return g.widths[i];
  const c = src.columns[i];
  let n = c.name.length + 3, ready = false;
  for (let r = 0; r < Math.min(src.count, 40); r++) { const row = src.row(r); if (row) { ready = true; if (row[i] !== null) n = Math.max(n, lineOf(row[i]).length); } }
  const w = Math.max(MIN, Math.min(MAX, Math.round(n * CHAR + 20)));
  if (ready || !src.count) g.widths[i] = w;
  return w;
}
export const moveColumn = (g, src, i, by) => { const shown = shownColumns(g, src), to = shown[shown.indexOf(i) + by]; if (to === undefined) return; const a = g.order.indexOf(i), b = g.order.indexOf(to); g.order[a] = to; g.order[b] = i; };

function layout(g, src) {
  const cols = [];
  let x = 0;
  for (const i of shownColumns(g, src)) { const w = widthOf(g, src, i); cols.push({ i, x, w }); x += w; }
  const bodyH = Math.max(0, g.h - HEAD), bodyW = Math.max(0, g.w - GUTTER), totalH = src.count * ROW;
  g.maxY = Math.max(0, totalH + 12 - bodyH); g.maxX = Math.max(0, x + 12 - bodyW);
  g.x = Math.max(0, Math.min(g.x, g.maxX)); g.y = Math.max(0, Math.min(g.y, g.maxY));
  return { cols, bodyH, bodyW, totalH, totalW: x };
}

/** Moves the selected cell and scrolls it into view. */
export function moveCell(g, src, dr, dc) {
  const cols = shownColumns(g, src);
  if (!src.count || !cols.length) return;
  const at = g.cell ?? { r: 0, c: cols[0] }, r = Math.max(0, Math.min(src.count - 1, g.cell ? at.r + dr : 0)), c = cols[Math.max(0, Math.min(cols.length - 1, cols.indexOf(at.c) + (g.cell ? dc : 0)))];
  g.cell = { r, c }; g.rows = new Set([r]); g.anchor = r;
  const l = layout(g, src), col = l.cols.find((x) => x.i === c);
  if (r * ROW < g.y) g.y = r * ROW; else if ((r + 1) * ROW > g.y + l.bodyH) g.y = (r + 1) * ROW - l.bodyH;
  if (col.x < g.x) g.x = col.x; else if (col.x + col.w > g.x + l.bodyW) g.x = Math.min(col.x, col.x + col.w - l.bodyW);
}
/** The selected rows, in order. */
export const pickedRows = (g) => [...g.rows].sort((a, b) => a - b);

/**
 * view: the workbench (it holds the drag and the menus). on: { sort(i), head(i, event, cx), cell(r, c, event, cx),
 * open(r, c, cx) }. edit: { r, c, state } draws a text field in that cell.
 */
export function renderGrid(t, view, id, g, src, on, edit = null) {
  const l = layout(g, src), first = Math.floor(g.y / ROW), last = Math.min(src.count - 1, Math.ceil((g.y + l.bodyH) / ROW)), z = zoom();
  const cols = l.cols.filter((c) => c.x + c.w > g.x && c.x < g.x + l.bodyW), font = mono();
  if (last >= first) src.need?.(first, last);

  const head = div().absolute().top(0).left(GUTTER).right(0).h(HEAD).overflow_hidden().children(cols.map((c) => {
    const col = src.columns[c.i], sorted = src.order?.column === c.i;
    return h_flex().id(`${id}-h${c.i}`).absolute().top(0).left(c.x - g.x).w(c.w).h(HEAD).px(8).gap(4).items_center().border_r(1).border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${col.name}${col.type ? ` · ${col.type}` : ""}${col.pk ? " · primary key" : ""}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { if (view.dragged) return; on.sort?.(c.i, cx); })
      .on_mouse_down("right", (e, cx) => on.head?.(c.i, e, cx))
      .when(Boolean(col.pk), (e) => e.child(ico("key", 11, t.ansi3)))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(sorted ? t.accent : t.foreground).child(col.name || "(no name)"))
      .when(sorted, (e) => e.child(div().flex_none().text_size(10).text_color(t.accent).child(src.order.desc ? "▼" : "▲")))
      .child(div().id(`${id}-w${c.i}`).absolute().top(0).right(0).w(6).h(HEAD).cursor_col_resize()
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); view.startDrag({ x: e.position.x, y: e.position.y, move: (dx) => { g.widths[c.i] = Math.max(MIN, c.w + dx); } }); }));
  }));

  const rows = [];
  for (let r = first; r <= last; r++) {
    const row = src.row(r), picked = g.rows.has(r), mark = src.rowMark?.(r), top = r * ROW - g.y;
    const back = mark === "deleted" ? tint(t.ansi1, "22") : mark === "new" ? tint(t.ansi2, "1c") : picked ? tint(t.accent, "1c") : r % 2 ? tint(t.foreground, "05") : CLEAR;
    rows.push(div().absolute().left(0).top(top).w(l.totalW).h(ROW).bg(back).children(!row ? [] : cols.map((c) => {
      const v = row[c.i], here = g.cell?.r === r && g.cell.c === c.i, changed = src.mark?.(r, src.columns[c.i].name);
      const box = h_flex().absolute().top(0).left(c.x - g.x).w(c.w).h(ROW).items_center().border_r(1).border_color(tint(t.border, "88")).bg(changed ? tint(t.ansi3, "2a") : CLEAR);
      if (edit && edit.r === r && edit.c === c.i) return box.px(4).bg(t.background).border_1().border_color(t.accent).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(edit.state).w_full().h_full().text_size(12).font_family(font));
      return box.px(8).when(here, (e) => e.border_1().border_color(t.accent)).child(div().w_full().truncate().text_size(12).font_family(font)
        .when(isNumber(src.columns[c.i].type) && v !== null, (e) => e.text_right())
        .when(mark === "deleted", (e) => e.line_through())
        .text_color(v === null || v === undefined ? t.dim : typeof v === "boolean" ? t.ansi5 : t.foreground)
        .child(v === undefined ? "default" : v === null ? "NULL" : v === "" ? " " : lineOf(v)));
    })));
  }
  const numbers = [];
  for (let r = first; r <= last; r++) numbers.push(h_flex().absolute().left(0).top(r * ROW - g.y).w(GUTTER).h(ROW).px(6).items_center().justify_end().text_size(10.5).text_color(g.rows.has(r) ? t.accent : t.dim).child(String((src.start ?? 0) + r + 1)));

  /** The cell under the pointer. `c` is null in the gutter and after the last column. */
  const at = (e) => {
    const x = (e.local_position?.x ?? 0) / z, y = (e.local_position?.y ?? 0) / z + g.y, r = Math.floor(y / ROW);
    if (r < 0 || r >= src.count) return null;
    const px = x - GUTTER + g.x;
    return { r, c: x < GUTTER ? null : l.cols.find((c) => px >= c.x && px < c.x + c.w)?.i ?? null };
  };
  const pick = (hit, m) => {
    if (m?.shift && g.anchor !== null) { g.rows = new Set(); for (let r = Math.min(g.anchor, hit.r); r <= Math.max(g.anchor, hit.r); r++) g.rows.add(r); } else if (m?.control || m?.platform) { if (g.rows.has(hit.r)) g.rows.delete(hit.r); else g.rows.add(hit.r); g.anchor = hit.r; } else { g.rows = new Set([hit.r]); g.anchor = hit.r; }
    g.cell = hit.c === null ? null : hit;
  };
  const body = div().id(`${id}-body`).absolute().top(HEAD).left(0).right(0).bottom(0).overflow_hidden()
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      view.focusGrid(g, src, on, cx);
      const hit = at(e);
      if (hit) { pick(hit, e.modifiers); if (e.click_count === 2 && hit.c !== null) on.open?.(hit.r, hit.c, cx); }
      cx.notify();
    })
    .on_mouse_down("right", (e, cx) => { const hit = at(e); if (!hit) return; if (!g.rows.has(hit.r)) pick(hit); else if (hit.c !== null) g.cell = hit; view.focusGrid(g, src, on, cx); on.cell?.(hit.r, hit.c, e, cx); cx.notify(); })
    .on_scroll_wheel((e, cx) => {
      cx.stop_propagation();
      const side = e.modifiers?.shift && !e.delta.x;
      g.x = Math.max(0, Math.min(g.maxX, g.x - (side ? e.delta.y : e.delta.x))); if (!side) g.y = Math.max(0, Math.min(g.maxY, g.y - e.delta.y));
      cx.notify();
    })
    .child(div().absolute().top(0).left(GUTTER).right(0).bottom(0).overflow_hidden().children(rows))
    .child(div().absolute().top(0).left(0).w(GUTTER).bottom(0).overflow_hidden().bg(t.surface).border_r(1).border_color(t.border).children(numbers));

  const bar = (axis) => {
    const down = axis === "y", size = down ? l.bodyH : l.bodyW, max = down ? g.maxY : g.maxX;
    if (max <= 0 || size < 40) return null;
    const len = Math.max(28, (size * size) / (size + max)), pos = ((size - len) * g[axis]) / max, from = g[axis];
    const b = div().id(`${id}-s${axis}`).absolute().rounded(4).bg(tint(t.foreground, "30")).hover((s) => s.bg(tint(t.foreground, "55")))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); view.startDrag({ x: e.position.x, y: e.position.y, move: (dx, dy) => { g[axis] = Math.max(0, Math.min(max, from + ((down ? dy : dx) * max) / (size - len))); } }); });
    return down ? b.right(2).w(7).top(HEAD + pos).h(len) : b.bottom(2).h(7).left(GUTTER + pos).w(len);
  };
  return div().id(id).relative().size_full().overflow_hidden().bg(t.background)
    .on_size_change((s, cx) => { const w = s.width / zoom(), h = s.height / zoom(); if (w !== g.w || h !== g.h) { g.w = w; g.h = h; cx.notify(); } })
    .child(div().absolute().top(0).left(0).right(0).h(HEAD).bg(t.surface).border_b(1).border_color(t.border)).child(head).child(body)
    .children([bar("y"), bar("x")].filter(Boolean));
}
