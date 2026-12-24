// The disk access of parking.js in Herdr.

import { commands, exec, readTextFile, writeTextFile, window } from "herdr";
import * as fs from "fs/promises";

/** A PowerShell string in single quotes. */
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Moves a folder. The `fs` of Herdr has no rename. The move is 1 rename on the same drive: it moves the whole folder
 * or nothing. Windows refuses it while a program has a file of the folder open, so it tries 3 times.
 */
async function move(from, to) {
  const windows = window()?.platform === "windows";
  const native = (p) => p.replace(/\//g, "\\");
  let error = "";
  for (let i = 0; i < 3; i++) {
    const r = windows
      ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `$ErrorActionPreference='Stop'; ${i ? "Start-Sleep -Milliseconds 700; " : ""}[IO.Directory]::Move(${quote(native(from))}, ${quote(native(to))})`])
      : await exec("mv", [from, to]);
    if (r.code === 0) return;
    error = String(r.stderr || r.stdout || `exit code ${r.code}`).trim().split("\n")[0];
  }
  throw new Error(`Could not move ${from.split("/").pop()}: ${error}`);
}

export const disk = {
  read: (path) => readTextFile(path).catch(() => null),
  // `expected`: the text that the caller read. A change by another program since then is an error, not a loss.
  write: async (path, text, expected) => {
    await writeTextFile(path, text, expected === undefined ? await readTextFile(path).catch(() => null) : expected);
  },
  remove: (path) => fs.unlink(path),
  list: (path) => fs.readdir(path).catch(() => []),
  mkdir: (path) => fs.mkdir(path, { recursive: true }).catch(() => null),
  move,
  isCommand: (text) => commands().some((c) => c.name === text),
};
