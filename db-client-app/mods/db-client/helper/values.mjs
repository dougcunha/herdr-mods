// The cell values that go to the mod as JSON: null, true/false, a number, or text.
// A number that JavaScript cannot hold exactly stays text.

export const MAX_CELL = 2000; // characters of a cell in a page; the cell detail reads all of it

const pad = (n, w = 2) => String(n).padStart(w, "0");
const hex = (b) => "0x" + Buffer.from(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength ?? b.length).toString("hex");

/** A Date that holds the wall clock of the database in its UTC fields. */
export function dateText(d, kind = "datetime") {
  if (Number.isNaN(d.getTime())) return "Invalid date";
  const date = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${d.getUTCMilliseconds() ? "." + pad(d.getUTCMilliseconds(), 3) : ""}`;
  return kind === "date" ? date : kind === "time" ? time : `${date} ${time}`;
}

export function cell(v, kind) {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (typeof v === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : String(v);
  if (v instanceof Date) return dateText(v, kind);
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return hex(v);
  return JSON.stringify(v);
}

/** A cell for a page: long text is cut, and says so in `cut`. */
export const short = (v) => (typeof v === "string" && v.length > MAX_CELL ? { cut: v.slice(0, MAX_CELL), size: v.length } : v);

/** An error for the person, with a `code` that the mod understands. */
export const fail = (message, code = "ERROR", extra = {}) => Object.assign(new Error(message), { code, ...extra });
