// Slack Web API transport and OS Credential Manager storage (`herdr-slack:<workspace>`).
// Mirrors jira-client.js security rules: tokens never enter shared.json, settings, plans, or argv.

import { exec, appHome, writeTextFile, window as appWindow } from "herdr";

const API_ORIGIN = "https://slack.com/api";
const service = (workspace) => `herdr-slack:${workspace}`;
export const platform = () => { try { return appWindow().platform; } catch { return "macos"; } };

const WORKSPACE_RE = /^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/i;
const TOKEN_RE = /^xox[pboa]-[A-Za-z0-9-]{20,256}$/;

export const validWorkspace = (ws) => WORKSPACE_RE.test(String(ws ?? "").trim());
export const validSlackToken = (tok) => TOKEN_RE.test(String(tok ?? "").trim());

/** Extract a clean workspace slug from input like "my-team", "my-team.slack.com", or URL. */
export const cleanWorkspace = (raw) => String(raw ?? "")
  .trim()
  .toLowerCase()
  .replace(/^https?:\/\//, "")
  .replace(/[/?#].*$/, "")
  .replace(/\.slack\.com$/, "");

const ps = (script) => exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", script]);
const VAULT = "[void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime]; $v = New-Object Windows.Security.Credentials.PasswordVault";
const psQuote = (s) => String(s ?? "").replace(/['\u2018-\u201B]/g, "$&$&");

const tokenCache = new Map();
const FRESH_MS = 10 * 60 * 1000;
const rateLimits = new Map(); // workspace -> epochMs when backoff ends

export class SlackError extends Error {
  constructor(code, message, { status = 0, retryAfter = 0 } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function rateLimitedUntil(workspace) {
  return rateLimits.get(cleanWorkspace(workspace)) ?? 0;
}

export function forgetSlack(workspace) {
  tokenCache.delete(cleanWorkspace(workspace));
}

export async function readSlackStore(workspace) {
  const ws = cleanWorkspace(workspace);
  if (!validWorkspace(ws)) return null;
  const os = platform();
  if (os === "macos") {
    const item = await exec("security", ["find-generic-password", "-s", service(ws), "-w"]).catch(() => null);
    const tok = (item?.stdout ?? "").trim();
    return tok && validSlackToken(tok) ? tok : null;
  }
  if (os === "linux") {
    const r = await exec("secret-tool", ["lookup", "service", "herdr-slack", "workspace", ws]).catch(() => null);
    const tok = (r?.stdout ?? "").trim();
    return tok && validSlackToken(tok) ? tok : null;
  }
  const r = await ps(`${VAULT}; try { $c = $v.FindAllByResource('${psQuote(service(ws))}')[0]; $c.RetrievePassword(); Write-Output $c.Password } catch {}`).catch(() => null);
  const tok = (r?.stdout ?? "").trim().split(/\r?\n/)[0]?.trim() ?? "";
  return tok && validSlackToken(tok) ? tok : null;
}

/** Read Slack token from OS Credential Manager (cached 10 min), with env fallback. */
export async function slackCredentials(workspace) {
  const ws = cleanWorkspace(workspace);
  if (!validWorkspace(ws)) return null;
  const hit = tokenCache.get(ws);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.token;

  const stored = await readSlackStore(ws);
  if (stored) {
    tokenCache.set(ws, { token: stored, at: Date.now() });
    return stored;
  }

  // Optional environment fallback (`SLACK_USER_TOKEN`, `SLACK_TOKEN`).
  const os = platform();
  if (os === "windows") {
    const r = await ps("$t = @($env:SLACK_USER_TOKEN, $env:SLACK_TOKEN) | Where-Object { $_ } | Select-Object -First 1; Write-Output $t").catch(() => null);
    const tok = (r?.stdout ?? "").trim().split(/\r?\n/)[0]?.trim() ?? "";
    if (tok && validSlackToken(tok)) {
      tokenCache.set(ws, { token: tok, at: Date.now() });
      return tok;
    }
  } else {
    for (const name of ["SLACK_USER_TOKEN", "SLACK_TOKEN"]) {
      const r = await exec("printenv", [name]).catch(() => null);
      const tok = r?.code === 0 ? (r.stdout ?? "").trim() : "";
      if (tok && validSlackToken(tok)) {
        tokenCache.set(ws, { token: tok, at: Date.now() });
        return tok;
      }
    }
  }
  return null;
}

async function clearSlackStore(ws) {
  const os = platform();
  if (os === "macos") {
    for (let i = 0; i < 10; i++) {
      const r = await exec("security", ["delete-generic-password", "-s", service(ws)]).catch(() => null);
      if (r?.code !== 0) break;
    }
  } else if (os === "linux") {
    await exec("secret-tool", ["clear", "service", "herdr-slack", "workspace", ws]).catch(() => null);
  } else {
    await ps(`${VAULT}; try { $v.FindAllByResource('${psQuote(service(ws))}') | ForEach-Object { $v.Remove($_) } } catch {}`).catch(() => null);
  }
}

/** Store a Slack token in the OS Credential Manager via a private temp file (never argv). */
export async function storeSlackToken(workspace, token) {
  const ws = cleanWorkspace(workspace);
  const tok = String(token ?? "").trim();
  if (!validWorkspace(ws)) return "Invalid Slack workspace name.";
  if (!validSlackToken(tok)) return "Token must start with xoxp- (recommended) or xoxb- and look like a valid Slack token.";

  const os = platform();
  const dir = `${appHome()}/data/sprint-pilot/private`;
  const file = `${dir}/s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const scrub = (text) => String(text ?? "").split(tok).join("***").trim();

  const made = os !== "windows"
    ? await exec("sh", ["-c", 'mkdir -p "$1" && chmod 700 "$1" && [ "$(stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1")" = 700 ] && rm -f "$1"/s-*', "sh", dir]).catch(() => null)
    : await ps(`New-Item -ItemType Directory -Force -Path '${psQuote(dir)}' | Out-Null; Get-ChildItem -LiteralPath '${psQuote(dir)}' -Filter 's-*' | Remove-Item -Force -ErrorAction SilentlyContinue`).catch(() => null);
  if (made?.code !== 0) return "Could not create a private folder for the token.";

  let r;
  try {
    await clearSlackStore(ws);
    if (os === "macos") {
      await writeTextFile(file, `add-generic-password -U -s "${service(ws)}" -a "slack" -l "Herdr Slack ${ws}" -w "${tok}"\n`, null);
      r = await exec("sh", ["-c", 'exec 3<"$1" && rm -f "$1" && security -i <&3', "sh", file]);
    } else if (os === "linux") {
      await writeTextFile(file, tok, null);
      r = await exec("sh", ["-c", 'exec 3<"$1" && rm -f "$1" && secret-tool store --label="Herdr Slack $2" service "herdr-slack" workspace "$2" <&3', "sh", file, ws]);
      if (r.code === 127) return "secret-tool is not installed (package libsecret-tools).";
    } else {
      await writeTextFile(file, tok, null);
      const f = psQuote(file);
      r = await ps(`${VAULT}; try { $t = (Get-Content -Raw -LiteralPath '${f}').Trim(); Remove-Item -LiteralPath '${f}' -Force; try { $v.FindAllByResource('${psQuote(service(ws))}') | ForEach-Object { $v.Remove($_) } } catch {}; $v.Add((New-Object Windows.Security.Credentials.PasswordCredential('${psQuote(service(ws))}', 'slack', $t))) } finally { if (Test-Path -LiteralPath '${f}') { Remove-Item -LiteralPath '${f}' -Force -ErrorAction SilentlyContinue } }`);
    }
  } catch (e) {
    return scrub(e?.message ?? e) || "The credential store refused the token.";
  } finally {
    await (os === "windows"
      ? ps(`Remove-Item -LiteralPath '${psQuote(file)}' -Force -ErrorAction SilentlyContinue`)
      : exec("rm", ["-f", file])).catch(() => null);
  }
  if (r?.code !== 0) return scrub(r?.stderr || r?.stdout) || "The credential store refused the token.";

  forgetSlack(ws);
  const back = await readSlackStore(ws);
  if (back !== tok) return "The credential store did not retain the token. Please try again.";
  return null;
}

export async function removeSlackToken(workspace) {
  const ws = cleanWorkspace(workspace);
  if (!validWorkspace(ws)) return;
  await clearSlackStore(ws);
  forgetSlack(ws);
}

/**
 * Call a Slack Web API method strictly on `https://slack.com/api/<method>`.
 * Returns `{ data, scopesHeader, tokenType }`.
 */
export async function slackApi(workspace, method, params = {}, { tokenOverride = null, post = false } = {}) {
  const ws = cleanWorkspace(workspace);
  if (!/^[a-z][a-z0-9._-]+$/i.test(String(method ?? ""))) {
    throw new SlackError("invalid_method", `Invalid Slack method: ${method}`);
  }
  const waitUntil = rateLimits.get(ws) ?? 0;
  if (!tokenOverride && waitUntil > Date.now()) {
    const secs = Math.ceil((waitUntil - Date.now()) / 1000);
    throw new SlackError("ratelimited", `Slack rate-limited; retry in ${secs}s.`, { status: 429, retryAfter: secs });
  }
  const token = tokenOverride || await slackCredentials(ws);
  if (!token) {
    throw new SlackError("no_token", `No Slack token stored for workspace "${ws}".`, { status: 401 });
  }

  let url = `${API_ORIGIN}/${method}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  let body;
  if (post) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    body = JSON.stringify(params ?? {});
  } else {
    const qs = Object.entries(params ?? {})
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join("&");
    if (qs) url += `?${qs}`;
  }

  const r = await fetch(url, { method: post ? "POST" : "GET", headers, ...(body ? { body } : {}) });
  const scopesHeader = r.headers?.get?.("x-oauth-scopes") ?? r.headers?.["x-oauth-scopes"] ?? "";

  if (r.status === 429) {
    const retryAfter = Math.max(5, Number(r.headers?.get?.("retry-after") ?? 30) || 30);
    rateLimits.set(ws, Date.now() + retryAfter * 1000);
    throw new SlackError("ratelimited", `Slack rate-limited (retry in ${retryAfter}s).`, { status: 429, retryAfter });
  }
  if (!r.ok) {
    throw new SlackError("http_error", `Slack HTTP ${r.status} on ${method}.`, { status: r.status });
  }
  const raw = await r.text();
  const data = raw ? JSON.parse(raw) : { ok: false, error: "empty_response" };
  if (!data?.ok) {
    const code = String(data?.error ?? "unknown_error");
    if ((code === "invalid_auth" || code === "token_revoked" || code === "account_inactive") && !tokenOverride) {
      forgetSlack(ws);
    }
    throw new SlackError(code, `Slack API ${method}: ${code}`, { status: r.status });
  }
  return { data, scopesHeader, tokenType: token.startsWith("xoxp-") ? "user" : token.startsWith("xoxb-") ? "bot" : "unknown" };
}
