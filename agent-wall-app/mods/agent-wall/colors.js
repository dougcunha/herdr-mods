// Foreground colors from the initial redraw of hc attach --observe. Keep palette
// indices until render so changing the Herdr theme also changes the card.
function rgb(values) {
  if (values.length !== 3 || values.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return null;
  return "#" + values.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function palette(n) {
  if (!Number.isInteger(n) || n < 0 || n > 255) return null;
  if (n < 16) return n;
  if (n >= 232) return rgb(Array(3).fill(8 + 10 * (n - 232)));
  return rgb([36, 6, 1].map((step) => {
    const v = Math.floor((n - 16) / step) % 6;
    return v ? 55 + 40 * v : 0;
  }));
}

function foreground(color, codes) {
  for (let i = 0; i < codes.length; i++) {
    const n = codes[i];
    if (n === 0 || n === 39) color = null;
    else if (n >= 30 && n <= 37) color = n - 30;
    else if (n >= 90 && n <= 97) color = n - 82;
    else if (n === 38 || n === 48 || n === 58) {
      const mode = codes[++i], size = mode === 2 ? 3 : mode === 5 ? 1 : 0;
      if (n === 38) color = size === 3 ? rgb(codes.slice(i + 1, i + 4)) : palette(codes[i + 1]);
      i += size;
    }
  }
  return color;
}

export function coloredRows(frame) {
  let color = null;
  const rows = [];
  for (const line of frame.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").split(/\r?\n/)) {
    const runs = [];
    for (const m of line.matchAll(/\x1b\[([0-9;]*)m|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\x1b.|[^\x00-\x1f]+/g)) {
      if (m[1] !== undefined) color = foreground(color, m[1].split(";").map(Number));
      else if (!m[0].startsWith("\x1b")) {
        const last = runs.at(-1);
        if (last && last[1] === color) last[0] += m[0];
        else runs.push([m[0], color]);
      }
    }
    while (runs.length && !runs.at(-1)[0].trim()) runs.pop();
    if (runs.length) runs.at(-1)[0] = runs.at(-1)[0].trimEnd();
    if (runs.length && runs.length <= 128 && runs.some(([, c]) => c != null)) rows.push(runs);
  }
  return rows;
}

// Only reuse colors when the actual text agrees, allowing for tailOf's dedent.
export function lineColors(lines, rows) {
  const result = [];
  let end = rows?.length ?? 0;
  for (let i = lines.length - 1; i >= 0 && end; i--) {
    if (!lines[i]) continue;
    for (let j = end - 1; j >= 0; j--) {
      const text = rows[j].map(([part]) => part).join("");
      if (!text.endsWith(lines[i]) || text.trimStart() !== lines[i].trimStart()) continue;
      let skip = text.length - lines[i].length;
      result[i] = rows[j].map(([part, c]) => {
        const visible = part.slice(skip);
        skip = Math.max(0, skip - part.length);
        return [visible, c];
      }).filter(([part]) => part);
      end = j;
      break;
    }
  }
  return result;
}
