// Compact pages keep large tool outputs on the machine where the agent runs.
export function transcript({ messages, meta }, end, limit = 36) {
  const results = new Map(), entries = [];
  for (const m of messages) {
    for (const r of m.toolResults ?? []) results.set(r.tool_use_id, r);
    if (m.text) entries.push({ kind: m.role === "user" ? "user" : "reply", text: m.text });
    for (const call of m.toolUses) entries.push({ kind: "tool", call });
  }
  const total = entries.length, to = Math.min(total, end ?? total);
  const items = [];
  let size = 0;
  function clip(value, max) {
    const s = String(value ?? "");
    return s.length > max ? s.slice(0, max) + "\n… (truncated)" : s;
  }
  for (let i = to - 1; i >= 0 && items.length < limit; i--) {
    const { kind, text, call } = entries[i];
    const item = { id: "entry-" + i, kind, text: clip(text, 48000) };
    if (call) {
      const r = results.get(call.tool_use_id);
      item.title = call.tool;
      item.input = clip(JSON.stringify(call.input, null, 2), 6000);
      item.text = clip(r?.text, 12000);
      item.status = !r ? "pending" : r.isError ? "failed" : "completed";
    }
    const length = Buffer.byteLength(JSON.stringify(item));
    if (items.length && size + length > 220000) break;
    items.unshift(item);
    size += length;
  }
  return { items, total, first: to - items.length, model: meta.model, cwd: meta.cwd };
}
