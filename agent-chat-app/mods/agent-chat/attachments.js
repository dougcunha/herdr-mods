import { unlink } from "fs/promises";
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, exec, pickFiles } from "herdr";
import { withFiles } from "./files.js";

const drafts = new Map();
export function attachments(key) {
  if (!drafts.has(key)) {
    if (drafts.size >= 100) drafts.delete(drafts.keys().next().value);
    drafts.set(key, { files: [], error: "", loading: false });
  }
  return drafts.get(key);
}

async function helper(request, timeout = 30000) {
  const file = appHome().replace(/\\/g, "/") + "/mods/agent-chat/helper/attachments.mjs";
  const r = await exec("node", [file, JSON.stringify(request)], { timeout });
  if (r.code) throw Error("Could not prepare attachments. Check Node.js and file access.");
  const data = JSON.parse(r.stdout);
  if (data.error) throw Error(data.error);
  return data;
}

export async function standaloneMessage(text, files, machine, host) {
  if (!files.length) return text;
  const paths = await helper({ ids: files.map(f => f.id), machine, host }, 510000);
  return withFiles(text, files, paths);
}

function imageMime(name) {
  const ext = String(name ?? "").split(".").pop().toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/png";
}

export async function standalonePayload(text, files, agent, machine, host) {
  if (!files.length) return { text, images: [] };
  const imageFiles = files.filter(f => Boolean(f.preview));
  const otherFiles = files.filter(f => !f.preview);
  const otherPaths = otherFiles.length ? await helper({ ids: otherFiles.map(f => f.id), machine, host }, 510000) : [];
  const codexRemotePaths = agent === "codex" && machine && imageFiles.length
    ? await helper({ ids: imageFiles.map(f => f.id), machine, host }, 510000)
    : null;
  return {
    text: otherFiles.length ? withFiles(text, otherFiles, otherPaths) : text,
    images: imageFiles.map((f, i) => ({
      id: f.id,
      name: f.name,
      path: codexRemotePaths?.[i] || f.path,
      mimeType: imageMime(f.name),
    })),
  };
}

export function addFiles(draft, cx, source) {
  if (draft.loading || draft.sending) return;
  draft.loading = true;
  draft.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      const paste = source === "paste";
      const paths = source === "pick" ? await pickFiles({ prompt: "Attach files", multiple: true }) : source;
      if (!paste && !paths?.length) return;
      if (!paste && paths.length + draft.files.length > 8) throw Error("Choose up to 8 files per message.");
      const batch = await helper({ paths: paste ? undefined : paths, paste, count: draft.files.length,
        size: draft.files.reduce((n, f) => n + f.size, 0) });
      draft.files.push(...batch);
    } catch (e) { draft.error = String(e.message || e); }
    finally { draft.loading = false; cx.notify(); }
  });
}

const size = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MiB" : Math.ceil(n / 1024) + " KiB";

export function tray(t, draft, machine) {
  return v_flex().w_full().flex_none().gap(4).text_size(12)
    .when(!!draft.error, e => e.child(div().text_color(t.ansi3).child(draft.error)))
    .when(draft.loading, e => e.child(div().text_color(t.muted).child("Preparing files…")))
    .when(!!draft.files.length, e => e
      .child(div().truncate().text_color(t.muted).child(draft.files.length + " of 8 files · " + (machine ? "Send to " + machine : "Local session")))
      .child(h_flex().id("attachments").w_full().h(62).overflow_x_scrollbar().gap(6)
        .children(draft.files.map(f => h_flex().flex_none().items_center().h(50).w(182).gap(6).px(6).rounded(7).bg(t.raised)
          .child(f.preview ? image(f.preview).size(36).flex_none() : div().text_color(t.accent).child("▤"))
          .child(v_flex().flex_1().min_w(0).child(div().truncate().child(f.name)).child(div().text_color(t.muted).child(size(f.size))))
          .child(div().id("remove-" + f.id).cursor_pointer().p(5).tooltip("Remove " + f.name).child("×")
            .on_click((_, cx) => {
              if (draft.sending || draft.loading) return;
              draft.files = draft.files.filter(other => other !== f);
              cx.spawn(async () => { try { await unlink(f.path); } catch { /* Cache sweep will retry. */ } });
              draft.error = "";
              cx.notify();
            }))))));
}

export function sentNotice(draft, cx, queued = false) {
  draft.notice = queued ? "✓ Queued" : "✓ Sent";
  const until = Date.now() + 2000;
  draft.sentUntil = until;
  cx.timer.after(2050, cx => {
    if (draft.sentUntil === until) { draft.sentUntil = 0; cx.notify(); }
  });
}

export function composerTools(t, draft, hint, demo = false) {
  const sent = draft.sentUntil > Date.now() && !draft.loading;
  const label = draft.sending ? draft.progress || "Sending…" : sent ? draft.notice : hint;
  return h_flex().flex_1().min_w(0).items_center().gap(8).text_size(12)
    .when(!draft.sending && !demo, e => e.child(attachButton(t, draft)))
    .when(!!draft.sending, e => e.child(svg("mods/agent-chat/sending.svg").size(16).flex_none().text_color(t.accent).spin(850)))
    .child(div().flex_1().min_w(0).truncate().text_color(draft.sending || sent ? t.accent : t.muted)
      .when(!!draft.sending || sent, e => e.font_semibold()).child(label));
}

function attachButton(t, draft) {
  return h_flex().items_center().gap(4).id("attach").cursor_pointer().flex_none().rounded(6).px(9).py(4).bg(t.raised).text_size(12)
    .tooltip("Attach files, drop them here or paste an image").hover(s => s.text_color(t.accent))
    .on_click((_, cx) => addFiles(draft, cx, "pick")).child(svg("mods/agent-chat/paperclip.svg").size(14).text_color(t.foreground)).child("Attach");
}
