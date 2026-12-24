// Finds database connections in a project folder: connection strings in appsettings*.json and .env files, and SQLite
// files. It only reads. What it finds goes to the form of a new connection, and the person saves it or not.

import fs from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", "bin", "obj", "dist", "build", "target", "vendor", "packages", "coverage", "__pycache__"]);
const MAX_FILES = 4000, MAX_DEPTH = 4;
const isSettings = (n) => /^appsettings(\.[\w-]+)*\.json$|^connectionstrings\.json$|^local\.settings\.json$/i.test(n);
const isEnv = (n) => /^\.env(\.[\w-]+)?$/i.test(n) && !/example|sample|template/i.test(n);
const isLite = (n) => /\.(db|db3|sqlite|sqlite3)$/i.test(n);

/** JSON with comments and trailing commas, as .NET reads it. */
export function looseJson(text) {
  let out = "", i = 0;
  text = text.replace(/^\uFEFF/, "");
  while (i < text.length) {
    if (text[i] === '"') { let j = i + 1; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1; out += text.slice(i, j + 1); i = j + 1; }
    else if (text.startsWith("//", i)) { while (i < text.length && text[i] !== "\n") i++; }
    else if (text.startsWith("/*", i)) { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; }
    else if (text[i] === "," && /^,\s*[}\]]/.test(text.slice(i, i + 200))) i++;
    else out += text[i++];
  }
  return JSON.parse(out);
}

/** The keys of a `Key=Value;` connection string, in lower case without spaces. */
function pairs(text) {
  const out = {};
  for (const m of text.matchAll(/\s*([^=;]+?)\s*=\s*("(?:[^"]|"")*"|'(?:[^']|'')*'|[^;]*)(?:;|$)/g)) {
    const v = m[2].trim();
    out[m[1].toLowerCase().replace(/\s+/g, "")] = /^"/.test(v) ? v.slice(1, -1).replace(/""/g, '"') : /^'/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v;
  }
  return out;
}

/** A connection from a connection string or a URL, or null: { driver, values, password }. */
export function parseConnection(text, folder = "") {
  text = String(text ?? "").trim();
  if (/^(postgres|postgresql|mssql|sqlserver):\/\//i.test(text)) {
    let u;
    try { u = new URL(text); } catch { return null; }
    const user = decodeURIComponent(u.username), password = decodeURIComponent(u.password), database = decodeURIComponent(u.pathname.slice(1));
    if (/^postgres/i.test(u.protocol)) return { driver: "postgres", values: { host: u.hostname, port: Number(u.port) || 5432, user, database, ...(/require|verify/.test(u.searchParams.get("sslmode") ?? "") && { ssl: "require" }) }, password };
    return { driver: "sqlserver", values: { address: u.hostname + (u.port ? `,${u.port}` : ""), login: "sql", user, database }, password };
  }
  if (/^(sqlite|file):/i.test(text)) return { driver: "sqlite", values: { file: path.resolve(folder, text.replace(/^(sqlite|file):(\/\/)?/i, "").replace(/\?.*$/, "").replace(/^\/([A-Za-z]:)/, "$1")) }, password: "" };
  if (!text.includes("=")) return null;
  const p = pairs(text), user = p.userid ?? p.uid ?? p.user ?? p.username ?? "", password = p.password ?? p.pwd ?? "", database = p.database ?? p.initialcatalog ?? "";
  if (p.host) return { driver: "postgres", values: { host: p.host, port: Number(p.port) || 5432, user, database }, password };
  const source = p.datasource ?? p.server ?? p.addr ?? p.address ?? p.filename;
  if (!source) return null;
  if (isLite(source) || p.filename) return { driver: "sqlite", values: { file: path.resolve(folder, source.replace(/^\|DataDirectory\|[\\/]?/i, "")) }, password: "" };
  if (/3306/.test(p.port ?? "") || p.sslmode || p.allowuservariables) return null; // MySQL
  if (/^(5432|543\d)$/.test(p.port ?? "")) return { driver: "postgres", values: { host: source, port: Number(p.port), user, database }, password };
  const windows = /^(true|yes|sspi)$/i.test(p.integratedsecurity ?? p.trusted_connection ?? "");
  return { driver: "sqlserver", values: { address: source.replace(/^tcp:/i, ""), login: windows ? "windows" : "sql", ...(!windows && { user }), database }, password };
}

export function detect(folder) {
  const out = [], seen = new Set();
  let files = 0;
  const add = (found, name, file) => {
    if (!found) return;
    const key = JSON.stringify([found.driver, found.values]);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...found, name, source: path.relative(folder, file).replace(/\\/g, "/") });
  };
  const project = path.basename(folder);
  const visit = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (++files > MAX_FILES) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < MAX_DEPTH && !SKIP.has(e.name.toLowerCase()) && !e.name.startsWith(".")) visit(full, depth + 1); continue; }
      try {
        if (isLite(e.name)) {
          const fd = fs.openSync(full, "r"), head = Buffer.alloc(15);
          fs.readSync(fd, head); fs.closeSync(fd);
          if (head.toString() === "SQLite format 3") add({ driver: "sqlite", values: { file: full.replace(/\\/g, "/") }, password: "" }, `${project} ${e.name}`, full);
        } else if (isSettings(e.name)) {
          const walk = (v, key) => {
            if (typeof v === "string") { if (/connection|database|sql|postgres|\bdb\b/i.test(key)) add(parseConnection(v, dir), `${project} ${key.split(":").at(-1)}`, full); } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}:${k}` : k);
          };
          walk(looseJson(fs.readFileSync(full, "utf8")), "");
        } else if (isEnv(e.name)) {
          const vars = {};
          for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
            const m = /^\s*(?:export\s+)?([\w.]+)\s*=\s*(.*?)\s*$/.exec(line);
            if (m) vars[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
          }
          for (const [k, v] of Object.entries(vars)) if (/url|uri|connection|dsn/i.test(k)) add(parseConnection(v, dir), `${project} ${k}`, full);
          if (vars.PGHOST || vars.POSTGRES_HOST || vars.POSTGRES_USER) {
            add({ driver: "postgres", values: { host: vars.PGHOST ?? vars.POSTGRES_HOST ?? "localhost", port: Number(vars.PGPORT ?? vars.POSTGRES_PORT) || 5432, user: vars.PGUSER ?? vars.POSTGRES_USER ?? "postgres", database: vars.PGDATABASE ?? vars.POSTGRES_DB ?? "" }, password: vars.PGPASSWORD ?? vars.POSTGRES_PASSWORD ?? "" }, `${project} PostgreSQL`, full);
          }
        }
      } catch { /* A file that cannot be read or is not valid has no connection for us. */ }
    }
  };
  visit(path.resolve(folder), 0);
  return out;
}
