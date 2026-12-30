import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";

const states = new Map();

function ensureContainer(request) {
  let state = states.get(request.id);
  if (!state) {
    state = { step: 0, selected: new Map(), inputs: new Map() };
    states.set(request.id, state);
  }
  for (const q of request.questions ?? []) {
    if (!state.selected.has(q.id)) state.selected.set(q.id, new Set());
  }
  return state;
}

// Create InputState instances outside render() (in cx.spawn / event handlers).
export function prepareQuestion(request) {
  if (!request || request.kind !== "question") return;
  const state = ensureContainer(request);
  for (const q of request.questions ?? []) {
    if (q.allowOther !== false && !state.inputs.has(q.id)) {
      state.inputs.set(q.id, InputState.new({ placeholder: q.secret ? "Enter custom value…" : "Other (type your answer)…" }));
    }
  }
}

export function syncQuestions(requests = []) {
  const active = new Set();
  for (const req of requests ?? []) {
    if (req?.kind !== "question") continue;
    active.add(req.id);
    prepareQuestion(req);
  }
  for (const id of [...states.keys()]) {
    if (!active.has(id)) releaseQuestion(id);
  }
}

export function releaseQuestion(id) {
  const state = states.get(id);
  if (!state) return;
  for (const input of state.inputs.values()) {
    try { input.release(); } catch {}
  }
  states.delete(id);
}

function btn(t, id, text, onClick, primary = false) {
  return h_flex().id(id).flex_none().px(11).h(29).rounded(7).cursor_pointer().justify_center().items_center()
    .text_size(12).font_medium()
    .bg(primary ? t.accent : t.raised)
    .text_color(primary ? t.accent_foreground ?? "#ffffff" : t.foreground)
    .hover(s => s.border_1().border_color(primary ? t.foreground : t.accent))
    .on_click((_, cx) => onClick(cx)).child(text);
}

export function questionCard(t, request, { onSubmit, onCancel, onStop }) {
  const questions = request.questions ?? [];
  if (!questions.length) return div();
  const st = ensureContainer(request);
  const idx = Math.max(0, Math.min(st.step, questions.length - 1));
  const q = questions[idx];
  const chosen = st.selected.get(q.id) ?? new Set();
  const otherInput = st.inputs.get(q.id);
  const last = idx === questions.length - 1;

  const toggle = (label, cx) => {
    if (q.multiSelect) {
      if (chosen.has(label)) chosen.delete(label);
      else chosen.add(label);
    } else {
      chosen.clear();
      chosen.add(label);
    }
    cx.notify();
  };

  const collect = () => {
    const answers = {};
    for (const item of questions) {
      const picks = [...(st.selected.get(item.id) ?? [])];
      const custom = st.inputs.get(item.id)?.value().trim();
      if (custom) picks.push(custom);
      answers[item.id] = picks;
    }
    return answers;
  };

  return v_flex().flex_none().gap(8).p(12).rounded(8).border_1().border_color(t.accent).bg(t.background)
    .child(h_flex().flex_none().items_center().gap(8)
      .child(div().font_semibold().text_color(t.accent).child("Question"))
      .when(!!q.header, e => e.child(div().px(6).py(1).rounded(4).bg(t.raised).text_size(11).text_color(t.foreground).child(q.header)))
      .child(div().flex_1())
      .when(questions.length > 1, e => e.child(div().text_size(11).text_color(t.muted).child((idx + 1) + " of " + questions.length))))
    .child(div().text_size(13).font_medium().text_color(t.foreground).child(q.question))
    .when(!!q.options?.length, e => e.child(v_flex().w_full().gap(5)
      .children(q.options.map((opt, oi) => {
        const active = chosen.has(opt.label);
        const marker = q.multiSelect ? (active ? "☑" : "☐") : (active ? "●" : "○");
        return h_flex().id("qopt-" + request.id + "-" + idx + "-" + oi).w_full().items_start().gap(8).px(10).py(7).rounded(7)
          .cursor_pointer().border_1().border_color(active ? t.accent : t.border).bg(active ? t.raised : t.surface)
          .hover(s => s.border_color(t.accent))
          .on_mouse_down("left", (_, cx) => cx.stop_propagation())
          .on_click((_, cx) => toggle(opt.label, cx))
          .child(div().flex_none().text_color(active ? t.accent : t.muted).child(marker))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().text_size(12).font_semibold().text_color(t.foreground).child(opt.label))
            .when(!!opt.description, d => d.child(div().text_size(11).text_color(t.muted).child(opt.description))));
      }))))
    .when(!!otherInput, e => e.child(h_flex().w_full().h(32).px(9).rounded(7).bg(t.surface).border_1().border_color(t.border)
      .child(Input.new(otherInput).flex_1().h_full().text_size(12).text_color(t.foreground))))
    .when(q.allowOther !== false && !otherInput, e => e.child(h_flex().id("qother-" + request.id + "-" + idx)
      .w_full().h(32).px(9).rounded(7).bg(t.surface).border_1().border_color(t.border).items_center().cursor_pointer()
      .text_size(12).text_color(t.muted).hover(s => s.border_color(t.accent))
      .on_mouse_down("left", (_, cx) => cx.stop_propagation())
      .on_click((_, cx) => {
        prepareQuestion(request);
        st.inputs.get(q.id)?.focus();
        cx.notify();
      })
      .child("Type custom answer…")))
    .child(h_flex().flex_none().items_center().gap(8)
      .when(!!onStop, e => e.child(btn(t, "qstop-" + request.id, "Stop", cx => { releaseQuestion(request.id); onStop(cx); })))
      .child(btn(t, "qcancel-" + request.id, "Decline", cx => { releaseQuestion(request.id); onCancel(cx); }))
      .child(div().flex_1())
      .when(idx > 0, e => e.child(btn(t, "qprev-" + request.id, "Back", cx => { st.step = idx - 1; cx.notify(); })))
      .when(!last, e => e.child(btn(t, "qnext-" + request.id, "Next", cx => { st.step = idx + 1; cx.notify(); }, true)))
      .when(last, e => e.child(btn(t, "qsubmit-" + request.id, "Submit", cx => {
        const answers = collect();
        releaseQuestion(request.id);
        onSubmit(answers, cx);
      }, true))));
}
