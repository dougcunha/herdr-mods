// Shared GPUI conversation, request banner, and composer components for Agent Chat.

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextView } from "gpui-base";
import { appHome, openOverlay, shared } from "herdr";
import { addFiles, composerTools, tray } from "./attachments.js";
import { autocompleteMenu } from "./autocomplete-ui.js";
import { questionCard } from "./question-ui.js";
import { composerKeys } from "./reply.js";

export const AGENT_NAMES = { codex: "Codex", claude: "Claude Code", agy: "Antigravity", opencode: "OpenCode" };
export const ALL_AGENTS = ["codex", "claude", "agy", "opencode"];
export const tint = (c, a) => /^#[0-9a-f]{6}$/i.test(c) ? c + a : c;

export const agentIcon = (t, agent) =>
  (agent === "agy" ? svg("icons/antigravity.svg").text_color(t.accent) : image("icons/" + agent + ".svg"))
    .size(16).flex_none();

export function actionButton(t, id, text, onClick, primary = false) {
  return h_flex().id(id).flex_none().px(11).h(29).rounded(7).cursor_pointer().justify_center().items_center()
    .text_size(12).font_medium()
    .bg(primary ? t.accent : t.raised)
    .text_color(primary ? t.accent_foreground ?? "#ffffff" : t.foreground)
    .hover(s => s.border_1().border_color(primary ? t.foreground : t.accent))
    .on_click((_, cx) => onClick(cx)).child(text);
}

export function codeBlock(text) {
  const s = String(text ?? "");
  const fence = "`".repeat(Math.max(3, ...(s.match(/`+/g) || []).map(x => x.length + 1)));
  return fence + "\n" + s + "\n" + fence;
}

export const markdownView = (id, text) => TextView.markdown(id, text).raw_html(false).selectable(true);

const row = () => h_flex().flex_none().items_center().gap(8);
const label = (text, color) => div().text_size(12).text_color(color).truncate().child(text);

export function renderMessagePart(t, part, id, width = 360) {
  if (!part.path) return div().w_full().text_size(14).child(markdownView(id, part.text));
  const scale = Math.min(1, Math.max(1, (width || 360) - 64) / part.width, 380 / part.height);
  const canOpen = !(shared("herdr-mods.disabled") ?? []).includes("image-viewer");
  return v_flex().id(id).flex_none().gap(4)
    .child(image(part.path).flex_none().w(part.width * scale).h(part.height * scale))
    .when(!!part.label, e => e.child(div().truncate().text_size(12).text_color(t.muted).child(part.label)))
    .when(canOpen, e => e.cursor_pointer().on_click(() => openOverlay({
      mod: "image-viewer", kind: "dialog", width: 920, height: 0.85,
      props: { file: appHome() + "/" + part.path },
    })));
}

export function renderEntry(t, i, opts) {
  const { agent, open, copied, width, onToggle, onCopy } = opts;
  if (i.kind === "group") {
    const expanded = open.has(i.id);
    const errors = i.tools.filter(x => x.status === "failed").length;
    const summary = i.tools.length + " tool calls" + (errors ? " · " + errors + " failed" : "");
    return v_flex().w_full().flex_none().gap(4)
      .child(row().id(i.id).px(10).py(8).rounded(7).bg(t.background).cursor_pointer()
        .on_click((_, cx) => onToggle(i.id, cx))
        .child(div().text_color(t.accent).child(expanded ? "⌄" : "›"))
        .child(div().flex_1().min_w(0).truncate().text_color(errors ? t.ansi3 : t.muted).child(summary)))
      .when(expanded, e => e.children(i.tools.map(tool => renderEntry(t, tool, opts))));
  }
  const box = v_flex().w_full().flex_none().gap(6).px(12);
  if (i.kind === "tool") {
    const expanded = open.has(i.id);
    const statusText = i.status === "completed" || i.status === "finished" ? "✓ Done" : i.status;
    const statusColor = i.status === "completed" || i.status === "finished" ? t.ansi2 : i.status === "failed" ? t.ansi1 : t.muted;
    return box.py(8).rounded(7).bg(t.background)
      .child(row().id(i.id).cursor_pointer().on_click((_, cx) => onToggle(i.id, cx))
        .child(label(expanded ? "⌄" : "›", t.accent))
        .child(div().flex_1().min_w(0).truncate().child(i.title))
        .child(label(statusText, statusColor)))
      .when(expanded, e => e.child(markdownView("detail-" + i.id, codeBlock(i.input ? i.input + "\n\n" + i.text : i.text))));
  }
  if (i.kind === "notice") return box.py(8).text_color(t.muted).child(i.text);
  const mine = i.kind === "user";
  return box.py(10).rounded(9).when(mine, e => e.bg(tint(t.accent, "14")))
    .child(row().when(!mine, e => e.child(agentIcon(t, agent)))
      .child(div().font_semibold().text_color(mine ? t.accent : t.foreground).child(mine ? "You" : (AGENT_NAMES[agent] || agent)))
      .child(div().flex_1())
      .when(Boolean(onCopy), e => e.child(div().id("copy-" + i.id).cursor_pointer().text_size(11).text_color(t.muted)
        .hover(s => s.text_color(t.accent)).child(copied === i.id ? "Copied" : "Copy")
        .on_click((_, cx) => onCopy(i, cx)))))
    .children((i.parts ?? [{ text: i.text }]).map((part, index) => renderMessagePart(t, part, "body-" + i.id + "-" + index, width)));
}

export function renderRequestBanner(t, request, { onAllow, onDecline, onSubmitAnswers, onStop }) {
  if (!request) return div();
  if (request.kind === "question") {
    return questionCard(t, request, {
      onSubmit: onSubmitAnswers,
      onCancel: onDecline,
      onStop,
    });
  }
  return v_flex().flex_none().gap(6).p(10).rounded(8).border_1().border_color(t.accent).bg(t.background)
    .child(div().font_semibold().truncate().child("Permission requested · " + request.title))
    .child(div().id("review-" + request.id).h(150).overflow_y_scrollbar().child(markdownView(request.id, codeBlock(request.detail))))
    .child(row()
      .when(Boolean(onStop), e => e.child(actionButton(t, "stop-request", "Stop", onStop)))
      .child(div().flex_1())
      .child(actionButton(t, request.id + "false", "Decline", onDecline))
      .child(actionButton(t, request.id + "true", "Allow once", onAllow, true)));
}

export function renderComposer(t, {
  id = "reply-area",
  input,
  draft,
  ac,
  machine,
  busy = false,
  active = false,
  hint = "Shift+Enter for a new line",
  demo = false,
  onSubmit,
  onStop,
  onPickAc,
  onAcComplete,
  onAcPrev,
  onAcNext,
  onAcClose,
}) {
  return v_flex().flex_none().rounded(10).border_1().border_color(t.border).bg(t.background).p(10).gap(6)
    .id(id).on_drop((event, cx) => { if (!demo) addFiles(draft, cx, event.paths); })
    .when(!!(draft.loading || draft.files.length || draft.error), e => e.child(tray(t, draft, machine)))
    .when(Boolean(ac?.isOpen()), e => e.child(autocompleteMenu(t, ac, onPickAc)))
    .child(composerKeys(div().w_full().child(Textarea.new(input).w_full().text_color(t.foreground).text_size(14)),
      onSubmit, ac ? {
        open: ac.isOpen(),
        complete: onAcComplete,
        prev: onAcPrev,
        next: onAcNext,
        close: onAcClose,
      } : null))
    .child(row()
      .child(composerTools(t, draft, hint, demo))
      .child(busy ? div().px(10).h(29).flex().items_center().text_size(12).text_color(t.muted).child("Send ↑")
        : active && onStop ? actionButton(t, "stop", "Stop", onStop)
        : actionButton(t, "send", "Send  ↑", onSubmit, true)));
}
