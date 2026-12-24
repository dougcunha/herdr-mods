// Positions in the text of an open document. No imports: the tests load this file in Node.
export function lineRangeOf(text, line) {
  if (!text || !Number.isInteger(line) || line < 1) return null;
  let cur = 1, start = 0;
  while (cur < line && start < text.length) {
    const nl = text.indexOf("\n", start);
    if (nl < 0) return null;
    start = nl + 1;
    cur++;
  }
  if (cur !== line || start >= text.length) return null;
  const nl = text.indexOf("\n", start);
  const rawEnd = nl < 0 ? text.length : nl;
  const end = rawEnd > start && text[rawEnd - 1] === "\r" ? rawEnd - 1 : rawEnd;
  return end > start ? { start, end } : null;
}

export function findDocMatches(text, query, max = 200) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!text || !q) return [];
  const hay = text.toLowerCase();
  const out = [];
  let at = 0;
  while (out.length < max) {
    const i = hay.indexOf(q, at);
    if (i < 0) break;
    out.push({ start: i, end: i + q.length });
    at = i + q.length;
  }
  return out;
}

// Where line `line` starts (the first line is 1). A line after the end gives the start of the last line.
export function lineStart(text, line) {
  let at = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf("\n", at);
    if (next < 0) break;
    at = next + 1;
  }
  return at;
}
