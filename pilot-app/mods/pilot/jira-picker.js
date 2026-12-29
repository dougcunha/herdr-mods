// Read-only Jira Cloud fetcher for Pilot's "Add from Jira" modal.
// Reuses the exact credential store & trusted-site rules from `issues-app/mods/issues/jira-client.js`.

import { exec, shared, window as appWindow } from "herdr";
import { extractJiraTargets, buildJiraSearchJql, normalizeJiraPickerIssue } from "./jira-picker-model.js";

const SITE_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const ATLASSIAN_RE = /\.(atlassian\.net|jira\.com)$/;
const VAR_RE = /^[A-Z_][A-Z0-9_]*$/;
const VAULT = "[void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime]; $v = New-Object Windows.Security.Credentials.PasswordVault";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const FRESH_MS = 10 * 60 * 1000;
const signIns = new Map();

const platform = () => { try { return appWindow().platform; } catch { return "macos"; } };
const service = (site) => `herdr-jira:${site}`;
const ps = (script) => exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]);

function personSite(site) {
  if (!SITE_RE.test(site ?? "")) return false;
  const trusted = shared("jira-sites") ?? [];
  const links = shared("space-links") ?? {};
  const defSite = String(shared("issues.defaultJira")?.site ?? "").trim().toLowerCase();
  return trusted.includes(site)
    || Object.values(links).some((l) => String(l?.jira?.site ?? "").trim().toLowerCase() === site)
    || defSite === site;
}

function trustedSite(site) {
  return SITE_RE.test(site ?? "") && (ATLASSIAN_RE.test(site) || personSite(site));
}

function base64(text) {
  const bytes = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = bytes.slice(i, i + 3);
    const n = (a << 16) | (b << 8) | c;
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

function sameHost(url, site) {
  if (typeof url !== "string" || !url) return true;
  const host = /^https?:\/\/([^/?#]*)/i.exec(url)?.[1]?.replace(/^.*@/, "").replace(/:\d+$/, "").toLowerCase();
  return host === site;
}

async function readStore(site) {
  if (!SITE_RE.test(site)) return null;
  const os = platform();
  if (os === "macos") {
    const item = await exec("security", ["find-generic-password", "-s", service(site), "-g"]).catch(() => null);
    const out = `${item?.stdout ?? ""}\n${item?.stderr ?? ""}`;
    const email = /"acct"<blob>="([^"]*)"/.exec(out)?.[1];
    const token = /^password: "(.*)"$/m.exec(out)?.[1];
    return email && token ? { email, token } : null;
  }
  if (os === "linux") {
    const r = await exec("secret-tool", ["search", "service", "herdr-jira", "site", site]).catch(() => null);
    const out = `${r?.stdout ?? ""}\n${r?.stderr ?? ""}`;
    const email = /^attribute\.account = (.*)$/m.exec(out)?.[1]?.trim();
    const token = /^secret = (.*)$/m.exec(out)?.[1]?.trim();
    return email && token ? { email, token } : null;
  }
  const r = await ps(`${VAULT}; try { $c = $v.FindAllByResource('${service(site)}')[0]; $c.RetrievePassword(); Write-Output $c.UserName; Write-Output $c.Password } catch {}`).catch(() => null);
  const [email, token] = (r?.stdout ?? "").split(/\r?\n/).map((x) => x.trim());
  return email && token ? { email, token } : null;
}

async function readEnv(names, from) {
  const fallback = platform() === "macos" ? "/bin/zsh" : "/bin/sh";
  const values = await Promise.all(names.map(async (name) => {
    if (!VAR_RE.test(name)) return "";
    const r = await (from === "app"
      ? exec("printenv", [name])
      : exec("sh", ["-c", `exec "\${SHELL:-${fallback}}" -lc "$1"`, "sh", `printenv ${name}`])).catch(() => null);
    return r?.code === 0 ? (r.stdout ?? "").trim() : "";
  }));
  return Object.fromEntries(names.map((n, i) => [n, values[i]]).filter(([, v]) => v));
}

async function credentials(site) {
  const hit = signIns.get(site);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.c;
  const remember = (c) => { signIns.set(site, { c, at: Date.now() }); return c; };
  const stored = await readStore(site);
  if (stored) return remember(stored);
  if (!trustedSite(site)) return null;
  const prefix = site.split(".")[0].toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const generic = ATLASSIAN_RE.test(site) && personSite(site);
  const os = platform();
  if (os === "windows") {
    const r = await ps(generic
      ? `$e = @($env:JIRA_${prefix}_EMAIL, $env:JIRA_EMAIL, $env:ATLASSIAN_USERNAME) | Where-Object { $_ } | Select-Object -First 1; $t = @($env:JIRA_${prefix}_API_TOKEN, $env:JIRA_API_TOKEN, $env:ATLASSIAN_API_KEY) | Where-Object { $_ } | Select-Object -First 1; Write-Output $e; Write-Output $t`
      : `Write-Output $env:JIRA_${prefix}_EMAIL; Write-Output $env:JIRA_${prefix}_API_TOKEN`).catch(() => null);
    const [e, t] = (r?.stdout ?? "").split(/\r?\n/).map((x) => x.trim());
    return e && t ? remember({ email: e, token: t }) : null;
  }
  const emails = [`JIRA_${prefix}_EMAIL`, ...(generic ? ["JIRA_EMAIL", "ATLASSIAN_USERNAME"] : [])];
  const tokens = [`JIRA_${prefix}_API_TOKEN`, ...(generic ? ["JIRA_API_TOKEN", "ATLASSIAN_API_KEY"] : [])];
  for (const from of ["app", "login"]) {
    const v = await readEnv([...emails, ...tokens], from);
    const e = emails.map((n) => v[n]).find(Boolean);
    const t = tokens.map((n) => v[n]).find(Boolean);
    if (e && t) return remember({ email: e, token: t });
  }
  return null;
}

/** Return configured Jira targets from Issues settings and linked spaces. */
export function getJiraTargets() {
  return extractJiraTargets({
    defaultJira: shared("issues.defaultJira"),
    spaceLinks: shared("space-links"),
    jiraSites: shared("jira-sites"),
  });
}

/** Fetch matching Jira issues (read-only) for Pilot's Jira Picker modal. */
export async function fetchJiraIssues({ site, project = "", filter = "", query = "", maxResults = 50 }) {
  const cleanSite = String(site ?? "").trim().toLowerCase();
  if (!trustedSite(cleanSite)) {
    throw new Error(`${cleanSite || "Site"} isn't a trusted Jira site. Link it in Issues first.`);
  }
  const c = await credentials(cleanSite);
  if (!c) {
    throw new Error(`No Jira sign-in found for ${cleanSite}. Sign in through the Issues panel first.`);
  }
  const jql = buildJiraSearchJql({ project, filter, query });
  const r = await fetch(`https://${cleanSite}/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${base64(`${c.email}:${c.token}`)}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jql,
      fields: ["summary", "status", "priority", "issuetype", "components", "labels", "description", "assignee"],
      maxResults,
    }),
  });
  if ((r.status >= 300 && r.status < 400) || !sameHost(r.url, cleanSite)) {
    throw new Error(`${cleanSite} redirected unexpectedly.`);
  }
  if (!r.ok) {
    if (r.status === 401) signIns.delete(cleanSite);
    const text = await r.text().catch(() => "");
    let message = text.slice(0, 260);
    try {
      const j = JSON.parse(text);
      message = [...(j.errorMessages ?? []), ...Object.values(j.errors ?? {})].join(" ") || message;
    } catch { /* ignore */ }
    throw new Error(`Jira ${r.status} (${cleanSite}): ${message}`);
  }
  const raw = await r.text();
  const data = raw ? JSON.parse(raw) : {};
  const issues = (data?.issues ?? []).map((it) => normalizeJiraPickerIssue(it, cleanSite));
  return { issues, jql };
}
