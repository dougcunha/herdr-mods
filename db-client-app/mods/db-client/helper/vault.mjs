// Passwords in the credential store of the system: the Windows Credential Manager, the macOS Keychain or the
// Secret Service. A password goes to the program through its input, never on a command line or in a file.

import { spawn } from "node:child_process";
import { fail } from "./values.mjs";

const service = (id) => `herdr-db-client:${id}`;

function run(cmd, args, input = "") {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => p.kill(), 30_000);
    p.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    p.stdin.on("error", () => {});
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    p.stdin.end(input);
  });
}

// PasswordVault needs Windows PowerShell 5: PowerShell 7 cannot load WinRT types. The texts travel as base64, so
// the code page of the console does not change them.
const PS = `$ErrorActionPreference='Stop'; [void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime]
$v = New-Object Windows.Security.Credentials.PasswordVault; $s = [Console]::In.ReadLine()`;
const CLEAR = "try { $v.FindAllByResource($s) | ForEach-Object { $v.Remove($_) } } catch {}";
const ps = (script, ...lines) => run("powershell", ["-NoProfile", "-NonInteractive", "-Command", `${PS}; ${script}`], lines.join("\n") + "\n");
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

export async function readPassword(id) {
  if (process.platform === "win32") {
    const r = await ps("try { $c = @($v.FindAllByResource($s))[0]; $c.RetrievePassword(); [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($c.Password)) } catch {}", service(id));
    const text = r.out.trim();
    return text ? Buffer.from(text, "base64").toString("utf8") : null;
  }
  if (process.platform === "darwin") {
    const r = await run("security", ["find-generic-password", "-s", service(id), "-w"]);
    return r.code === 0 ? Buffer.from(r.out.trim(), "base64").toString("utf8") : null;
  }
  const r = await run("secret-tool", ["lookup", "service", "herdr-db-client", "connection", id]).catch(() => null);
  return r?.code === 0 && r.out ? r.out : null;
}

export async function savePassword(id, password) {
  let r;
  if (process.platform === "win32") {
    r = await ps(`${CLEAR}; $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine())); $v.Add((New-Object Windows.Security.Credentials.PasswordCredential($s, 'herdr', $p)))`, service(id), b64(password));
  } else if (process.platform === "darwin") {
    r = await run("security", ["-i"], `add-generic-password -U -s "${service(id)}" -a "herdr" -l "Herdr Database" -w "${b64(password)}"\n`);
  } else {
    r = await run("secret-tool", ["store", "--label=Herdr Database", "service", "herdr-db-client", "connection", id], password)
      .catch(() => { throw fail("secret-tool is not installed (package libsecret-tools). Use \"Ask every time\" or an environment variable."); });
  }
  if (r.code !== 0 || (await readPassword(id)) !== password) throw fail("The credential store of the system did not keep the password. Use \"Ask every time\" or an environment variable.");
}

export async function deletePassword(id) {
  if (process.platform === "win32") await ps(CLEAR, service(id));
  else if (process.platform === "darwin") await run("security", ["delete-generic-password", "-s", service(id)]);
  else await run("secret-tool", ["clear", "service", "herdr-db-client", "connection", id]).catch(() => {});
}
