import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

// Sprint Pilot's loading card and compact refresh strip. Percentages are
// stage milestones. A single opaque request pulses without claiming a percent.
export function loadingRow(t, mod, label, progress = {}) {
  const { pct, detail, stages = [], active = 0 } = progress;
  const measured = Number.isFinite(pct);
  const percent = measured ? Math.max(0, Math.min(100, Math.round(pct))) : null;
  const muted = t.muted ?? t.dim;
  const fill = div().h(6).rounded_full().bg(t.accent);
  if (measured) fill.w(percent + "%");
  else fill.w_full().loop("opacity", { from: 0.2, to: 0.85, period: 1100 });
  return v_flex().w_full().min_w(0).flex_none().gap(7)
    .child(h_flex().w_full().min_w(0).gap(8).items_center()
      .child(svg(`mods/${mod}/loading.svg`).size(14).flex_none().text_color(t.accent).spin(900))
      .child(div().flex_1().min_w(0).text_size(12).font_medium().text_color(t.foreground).truncate().child(label))
      .when(measured, e => e.child(div().text_size(11).font_medium().text_color(t.accent).child(percent + "%"))))
    .when(Boolean(detail), e => e.child(div().text_size(11.5).text_color(muted).truncate().child(detail)))
    .child(h_flex().w_full().h(6).rounded_full().bg(t.raised ?? t.border).overflow_hidden().child(fill))
    .children(stages.map((stage, i) => h_flex().gap(8).items_center().text_size(11.5)
      .child(div().w(14).text_color(i < active ? t.ansi2 : i === active ? t.accent : t.dim)
        .child(i < active ? "✓" : i === active ? "●" : "○"))
      .child(div().flex_1().min_w(0).truncate().text_color(i === active ? t.foreground : muted).child(stage))));
}

export function loadingPanel(t, mod, label, detail = "", progress = {}) {
  return v_flex().flex_1().min_h(0).min_w(0).items_center().justify_center().p(16)
    .child(loadingRow(t, mod, label, { ...progress, detail }).max_w(440).p(18).gap(10)
      .rounded(10).border_1().border_color(t.border).bg(t.surface ?? t.background));
}
