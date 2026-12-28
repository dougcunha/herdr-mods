// High-level Slack collectors, preview, and confirmed reply helpers for Sprint Pilot.
// Degrades gracefully per granted OAuth scope (never fails the whole integration on missing_scope).

import { shared } from "herdr";
import { slackApi, cleanWorkspace, validWorkspace, slackCredentials, rateLimitedUntil } from "./slack-client.js";
import {
  parseScopes,
  capabilitiesOf,
  slackTsMs,
  slackDeepLink,
  isUnansweredByMe,
  slackMessageToWorkItem,
  dedupeSlackItems,
  applyLocalSlackState,
} from "./slack-model.js";

const WINDOW_SEC = 14 * 24 * 60 * 60;
const authCache = new Map(); // workspace -> { at, auth }
const userNameCache = new Map(); // `${ws}:${userId}` -> name
const AUTH_FRESH_MS = 10 * 60 * 1000;

export function configuredWorkspace() {
  return cleanWorkspace(shared("sprint-pilot.slackWorkspace") || "");
}

export function clearSlackAuthCache(workspace = "") {
  if (workspace) authCache.delete(cleanWorkspace(workspace));
  else authCache.clear();
}

/** Validate token identity & scopes via `auth.test` and `x-oauth-scopes`. */
export async function testSlackAuth(workspace, tokenOverride = null) {
  const ws = cleanWorkspace(workspace);
  if (!validWorkspace(ws)) return { ok: false, workspace: ws, error: "Enter a valid Slack workspace slug." };
  if (!tokenOverride) {
    const hit = authCache.get(ws);
    if (hit && Date.now() - hit.at < AUTH_FRESH_MS) return hit.auth;
  }
  const { data, scopesHeader, tokenType } = await slackApi(ws, "auth.test", {}, { tokenOverride });
  const scopes = parseScopes(scopesHeader);
  const capabilities = capabilitiesOf(scopes, tokenType);
  const auth = {
    ok: true,
    workspace: ws,
    userId: String(data.user_id ?? ""),
    user: String(data.user ?? ""),
    teamId: String(data.team_id ?? ""),
    team: String(data.team ?? ws),
    tokenType,
    scopes: [...scopes],
    capabilities,
    missingHints: capabilities.missingHints,
  };
  if (!tokenOverride) authCache.set(ws, { at: Date.now(), auth });
  return auth;
}

async function resolveUserName(ws, userId, canReadUsers) {
  const id = String(userId ?? "").trim();
  if (!id) return "Someone";
  const key = `${ws}:${id}`;
  if (userNameCache.has(key)) return userNameCache.get(key);
  if (!canReadUsers) return id;
  try {
    const { data } = await slackApi(ws, "users.info", { user: id });
    const name = data?.user?.profile?.display_name || data?.user?.real_name || data?.user?.name || id;
    userNameCache.set(key, name);
    return name;
  } catch {
    return id;
  }
}

const isScopeErr = (e) => e?.code === "missing_scope" || e?.code === "not_allowed_token_type" || e?.code === "cannot_use_search_api";

/** Collect pending Slack WorkItems across enabled signal collectors. */
export async function fetchSlackWorkItems(workspace, localSlackMap = {}) {
  const ws = cleanWorkspace(workspace);
  if (!ws || !validWorkspace(ws)) return { items: [], auth: null, error: "", rateLimitedUntil: 0 };

  const tok = await slackCredentials(ws);
  if (!tok) return { items: [], auth: null, error: "", rateLimitedUntil: 0 };

  const limited = rateLimitedUntil(ws);
  if (limited > Date.now()) {
    return { items: [], auth: authCache.get(ws)?.auth ?? null, error: "Slack rate-limited; waiting to retry.", rateLimitedUntil: limited };
  }

  let auth;
  try {
    auth = await testSlackAuth(ws);
  } catch (e) {
    return { items: [], auth: null, error: String(e?.message ?? e), rateLimitedUntil: rateLimitedUntil(ws) };
  }

  const caps = auth.capabilities;
  const minTsSec = Math.floor(Date.now() / 1000) - WINDOW_SEC;
  const collected = [];
  const warnings = [];

  // 1. @mentions via search.messages (User Token only)
  if (caps.mentions) {
    try {
      const { data } = await slackApi(ws, "search.messages", {
        query: `<@${auth.userId}>`,
        sort: "timestamp",
        sort_dir: "desc",
        count: 20,
      });
      for (const m of data?.messages?.matches ?? []) {
        if (!m?.channel?.id || !m?.ts) continue;
        if (m.user === auth.userId || Number(m.ts) < minTsSec) continue;
        const chName = m.channel.name ? (m.channel.is_im ? `DM · ${m.channel.name}` : `#${m.channel.name}`) : m.channel.id;
        collected.push(slackMessageToWorkItem({
          teamId: auth.teamId,
          channelId: m.channel.id,
          channelName: chName,
          ts: m.ts,
          threadTs: m.thread_ts || null,
          latestTs: m.ts,
          permalink: m.permalink || "",
          deepLink: slackDeepLink(auth.teamId, m.channel.id, m.ts),
          signal: "mention",
          author: m.username || await resolveUserName(ws, m.user, caps.users),
          authorId: m.user || "",
          preview: m.text || "",
        }, ws));
      }
    } catch (e) {
      if (!isScopeErr(e)) warnings.push(`Mentions: ${e?.message ?? e}`);
    }
  }

  // 2. Unanswered DMs
  if (caps.dms) {
    try {
      const { data } = await slackApi(ws, "users.conversations", { types: "im", exclude_archived: "true", limit: 25 });
      const ims = (data?.channels ?? []).slice(0, 12);
      for (const ch of ims) {
        if (!ch?.id) continue;
        const hist = await slackApi(ws, "conversations.history", { channel: ch.id, limit: 5 }).catch(() => null);
        const msgs = hist?.data?.messages ?? [];
        const { pending, latest } = isUnansweredByMe(msgs, auth.userId, { requireParticipation: false });
        if (!pending || !latest || Number(latest.ts) < minTsSec) continue;
        const author = await resolveUserName(ws, latest.user, caps.users);
        collected.push(slackMessageToWorkItem({
          teamId: auth.teamId,
          channelId: ch.id,
          channelName: `DM · ${author}`,
          ts: latest.ts,
          threadTs: latest.thread_ts || null,
          latestTs: latest.ts,
          permalink: "",
          deepLink: slackDeepLink(auth.teamId, ch.id, latest.ts),
          signal: "dm",
          author,
          authorId: latest.user || "",
          preview: latest.text || "",
        }, ws));
      }
    } catch (e) {
      if (!isScopeErr(e)) warnings.push(`DMs: ${e?.message ?? e}`);
    }
  }

  // 3. Joined threads with newer replies
  if (caps.threads) {
    try {
      if (caps.mentions && auth.tokenType === "user") {
        const { data } = await slackApi(ws, "search.messages", { query: "from:me", sort: "timestamp", sort_dir: "desc", count: 25 });
        const seen = new Set();
        const threads = [];
        for (const m of data?.messages?.matches ?? []) {
          const chId = m?.channel?.id;
          const tTs = m?.thread_ts || (m?.reply_count > 0 ? m?.ts : null);
          if (!chId || !tTs || Number(m.ts) < minTsSec) continue;
          const key = `${chId}:${tTs}`;
          if (seen.has(key)) continue;
          seen.add(key);
          threads.push({ chId, chName: m.channel?.name ? `#${m.channel.name}` : chId, tTs, permalink: m.permalink || "" });
          if (threads.length >= 10) break;
        }
        for (const th of threads) {
          const rep = await slackApi(ws, "conversations.replies", { channel: th.chId, ts: th.tTs, limit: 25 }).catch(() => null);
          const { pending, latest } = isUnansweredByMe(rep?.data?.messages ?? [], auth.userId, { requireParticipation: true });
          if (!pending || !latest || Number(latest.ts) < minTsSec) continue;
          const author = await resolveUserName(ws, latest.user, caps.users);
          collected.push(slackMessageToWorkItem({
            teamId: auth.teamId,
            channelId: th.chId,
            channelName: th.chName,
            ts: latest.ts,
            threadTs: th.tTs,
            latestTs: latest.ts,
            permalink: th.permalink,
            deepLink: slackDeepLink(auth.teamId, th.chId, latest.ts),
            signal: "thread",
            author,
            authorId: latest.user || "",
            preview: latest.text || "",
          }, ws));
        }
      } else {
        const types = ["public_channel", "private_channel", "mpim"]
          .filter((ty) => (ty === "public_channel" ? auth.scopes.includes("channels:history") : ty === "private_channel" ? auth.scopes.includes("groups:history") : auth.scopes.includes("mpim:history")))
          .join(",");
        if (types) {
          const { data } = await slackApi(ws, "users.conversations", { types, exclude_archived: "true", limit: 15 });
          for (const ch of (data?.channels ?? []).slice(0, 8)) {
            const hist = await slackApi(ws, "conversations.history", { channel: ch.id, limit: 15 }).catch(() => null);
            for (const m of hist?.data?.messages ?? []) {
              if (!m?.reply_count || !m?.latest_reply || Number(m.latest_reply) < minTsSec) continue;
              if (!Array.isArray(m.reply_users) || !m.reply_users.includes(auth.userId)) continue;
              const rep = await slackApi(ws, "conversations.replies", { channel: ch.id, ts: m.ts, limit: 25 }).catch(() => null);
              const { pending, latest } = isUnansweredByMe(rep?.data?.messages ?? [], auth.userId, { requireParticipation: true });
              if (!pending || !latest) continue;
              const author = await resolveUserName(ws, latest.user, caps.users);
              collected.push(slackMessageToWorkItem({
                teamId: auth.teamId,
                channelId: ch.id,
                channelName: ch.name ? `#${ch.name}` : ch.id,
                ts: latest.ts,
                threadTs: m.ts,
                latestTs: latest.ts,
                permalink: "",
                deepLink: slackDeepLink(auth.teamId, ch.id, latest.ts),
                signal: "thread",
                author,
                authorId: latest.user || "",
                preview: latest.text || "",
              }, ws));
            }
          }
        }
      }
    } catch (e) {
      if (!isScopeErr(e)) warnings.push(`Threads: ${e?.message ?? e}`);
    }
  }

  // 4. Saved / Later items
  if (caps.saved) {
    try {
      const { data } = await slackApi(ws, "stars.list", { count: 20 });
      for (const s of data?.items ?? []) {
        if (s?.type !== "message" || !s?.message?.ts || !s?.channel) continue;
        const m = s.message;
        const author = await resolveUserName(ws, m.user, caps.users);
        collected.push(slackMessageToWorkItem({
          teamId: auth.teamId,
          channelId: s.channel,
          channelName: s.channel,
          ts: m.ts,
          threadTs: m.thread_ts || null,
          latestTs: m.ts,
          permalink: m.permalink || "",
          deepLink: slackDeepLink(auth.teamId, s.channel, m.ts),
          signal: "saved",
          author,
          authorId: m.user || "",
          preview: m.text || "",
        }, ws));
      }
    } catch (e) {
      if (!isScopeErr(e)) warnings.push(`Saved: ${e?.message ?? e}`);
    }
  }

  const deduped = dedupeSlackItems(collected);
  const items = applyLocalSlackState(deduped, localSlackMap);
  return {
    items,
    auth,
    error: warnings.join(" · "),
    rateLimitedUntil: rateLimitedUntil(ws),
  };
}

/** Fetch recent messages in a thread for inline preview (gracefully degrades if history scope is missing). */
export async function fetchThreadPreview(workspace, channelId, threadTs) {
  const ws = cleanWorkspace(workspace);
  const ts = String(threadTs ?? "").trim();
  if (!ws || !channelId || !ts) return { messages: [], degraded: true, reason: "Missing thread reference." };
  try {
    const auth = await testSlackAuth(ws).catch(() => null);
    const canUsers = Boolean(auth?.capabilities?.users);
    const { data } = await slackApi(ws, "conversations.replies", { channel: channelId, ts, limit: 15 });
    const raw = (data?.messages ?? []).sort((a, b) => slackTsMs(a.ts) - slackTsMs(b.ts)).slice(-12);
    const messages = [];
    for (const m of raw) {
      messages.push({
        ts: String(m.ts ?? ""),
        author: await resolveUserName(ws, m.user || m.username, canUsers),
        isMe: Boolean(auth?.userId && m.user === auth.userId),
        text: String(m.text ?? "").trim(),
      });
    }
    return { messages, degraded: false, reason: "" };
  } catch (e) {
    if (isScopeErr(e)) {
      return { messages: [], degraded: true, reason: "History scope missing for this channel — open in Slack to view the full thread." };
    }
    return { messages: [], degraded: true, reason: String(e?.message ?? e) };
  }
}

/** Post a confirmed inline reply to Slack (`chat.postMessage`). */
export async function postSlackReply(workspace, { channelId, threadTs = null, text }) {
  const ws = cleanWorkspace(workspace);
  const body = String(text ?? "").trim();
  if (!ws || !channelId) throw new Error("Missing Slack channel.");
  if (!body) throw new Error("Reply text cannot be empty.");
  const payload = { channel: channelId, text: body, ...(threadTs ? { thread_ts: threadTs } : {}) };
  const { data } = await slackApi(ws, "chat.postMessage", payload, { post: true });
  return { ok: true, ts: data?.ts ?? "", channel: data?.channel ?? channelId };
}
