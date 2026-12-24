import { exec } from "herdr";

// Remote terminal editors: probed once per remote machine and cached in memory.
// On remote Windows with Git Bash on PATH, `sh` would return MSYS paths like /usr/bin/vim
// that PowerShell cannot run, so `uname -s` redirects Windows remotes to PowerShell Get-Command.
const REMOTE_EDITORS = ["micro", "nvim", "hx", "vim", "nano", "vi"];
export const REMOTE_EDITOR_TTL = 5 * 60 * 1000;
export const REMOTE_EDITOR_RETRY = 30 * 1000;
export const remoteEditorsCache = new Map(); // machine -> { windows, editors: [{ name, cmd }], at }
export const remoteEditorsPending = new Set();

export async function probeRemoteEditors(on) {
  const shScript = 'case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*|CYGWIN*) printf "__WIN__\\n"; exit 0;; esac; PATH="$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"; for e in ' + REMOTE_EDITORS.join(" ") + '; do p=$(command -v "$e" 2>/dev/null) && [ -n "$p" ] && printf "%s\\t%s\\n" "$e" "$p"; done; exit 0';
  let isWin = false;
  let r = null;
  try {
    r = await exec("sh", ["-c", shScript], { on, timeout: 8000 });
    if (r.stdout.trim() === "__WIN__") isWin = true;
  } catch (e) {
    if (String(e).includes("cannot start sh: program not found")) isWin = true;
    else throw e;
  }
  if (isWin) {
    const psList = REMOTE_EDITORS.map(e => `'${e}'`).join(",");
    const pr = await exec("powershell", ["-NoProfile", "-Command", `foreach ($e in ${psList}) { if (Get-Command $e -ErrorAction SilentlyContinue) { $e } }`], { on, timeout: 8000 });
    const editors = pr.stdout.split(/\r?\n/).map(s => s.trim()).filter(s => REMOTE_EDITORS.includes(s)).map(name => ({ name, cmd: name }));
    return { windows: true, editors, at: Date.now() };
  }
  const editors = [];
  for (const line of (r?.stdout ?? "").split(/\r?\n/)) {
    const [name, cmd] = line.split("\t");
    if (name && cmd && REMOTE_EDITORS.includes(name.trim())) editors.push({ name: name.trim(), cmd: cmd.trim() });
  }
  return { windows: false, editors, at: Date.now() };
}
