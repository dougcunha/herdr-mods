// Pure sequential handoff helpers for moving a session between Structured and Terminal modes.

export const SAFE_SESSION_ID = /^[A-Za-z0-9_-]{6,80}$/;

const machineOf = (address) => (String(address ?? "").includes("/") ? String(address).slice(0, String(address).indexOf("/")) : null);

export function resumeArgv(agent, sessionId) {
  const id = String(sessionId ?? "");
  if (!SAFE_SESSION_ID.test(id)) return null;
  switch (agent) {
    case "claude": return ["claude", "--resume", id];
    case "codex": return ["codex", "resume", id];
    case "agy": return ["agy", "--conversation", id];
    case "opencode": return ["opencode", "--session", id];
    default: return null;
  }
}

export function findLiveTerminalForSession(terminalsList, { agent, remote, machine = null } = {}) {
  if (!Array.isArray(terminalsList) || !agent || !remote) return null;
  const targetMachine = machine ?? null;
  return terminalsList.find(t =>
    t?.state === "live" &&
    t.status &&
    t.labels?.["resume.session"] === remote &&
    t.labels?.["resume.agent"] === agent &&
    machineOf(t.address) === targetMachine
  ) ?? null;
}

export function canHandoffToTerminal(chat) {
  return Boolean(
    chat &&
    chat.state === "Ready" &&
    !chat.requests?.length &&
    chat.cwd &&
    resumeArgv(chat.agent, chat.remote)
  );
}

export function canPromoteToStructured(target) {
  return Boolean(
    target?.id &&
    target?.agent &&
    !target.a?.offline &&
    ["idle", "done"].includes(target.a?.status) &&
    SAFE_SESSION_ID.test(target.id)
  );
}
