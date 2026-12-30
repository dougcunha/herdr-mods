// The version check of the Herdr mods: the SETUP-PROMPT.md on GitHub, the
// record that the last run of the prompt wrote, and the state that every
// copy of this mod shares.

import { appHome, readTextFile, writeTextFile, shared, setShared } from "herdr";
import {
  CHANNELS, DEFAULT_CHANNEL, REPO, normalizeChannel, rawBase, sourceUrl, notesUrl, notesIndexUrl, readmeUrl,
  repoUrlForChannel, stateMatchesChannel, isUpdateAvailable, canReturnToStable, buildUpdateTask,
} from "./channel.js";
import { MAX_NOTES, compareVersions, noteVersions, parseVersion, readVersionLine } from "./version.js";

export {
  CHANNELS, DEFAULT_CHANNEL, REPO, normalizeChannel, rawBase, sourceUrl, notesUrl, notesIndexUrl, readmeUrl,
  repoUrlForChannel, stateMatchesChannel, isUpdateAvailable, canReturnToStable, buildUpdateTask,
  MAX_NOTES, compareVersions, noteVersions,
};

export const MOD = "mods-hub";
/** The name of this mod before version 5 of the setup. Its shared state is read once. */
const OLD_MOD = "mods-update";
export const CHANNEL_KEY = "herdr-mods.channel";
export const channel = () => normalizeChannel(shared(CHANNEL_KEY));
export const SOURCE = sourceUrl(DEFAULT_CHANNEL);

/** How often a copy downloads SETUP-PROMPT.md again. */
export const CHECK_EVERY = 6 * 60 * 60 * 1000;

const START = "<!-- prompt-start -->";
const END = "<!-- prompt-end -->";

export const icon = (name) => `mods/${MOD}/${name}.svg`;

/** A path with forward slashes, for text that an agent reads. */
const slashes = (p) => String(p).replace(/\\/g, "/");

export const recordPath = () => `${slashes(appHome())}/data/herdr-mods-setup.json`;
export const promptPath = () => `${slashes(appHome())}/data/herdr-mods-setup-prompt.md`;

/**
 * Reads SETUP-PROMPT.md. `version`: the version in the
 * `<!-- herdr-mods-version: 1.0.0 -->` line (null if the line is missing).
 * The old `herdr-mods-setup-version` line is only for a mods-hub before 1.0.0.
 * `prompt`: the text between `<!-- prompt-start -->` and
 * `<!-- prompt-end -->`, without the code fence around it (null if a marker
 * is missing).
 */
export function parseSetup(text) {
  const t = String(text ?? "").replace(/\r\n/g, "\n");
  const version = readVersionLine(t);
  const start = t.indexOf(START);
  const end = start < 0 ? -1 : t.indexOf(END, start + START.length);
  if (start < 0 || end < 0) return { version, prompt: null };
  const lines = t.slice(start + START.length, end).trim().split("\n");
  const fence = lines[0]?.match(/^(`{3,}|~{3,})/)?.[1];
  if (fence) {
    lines.shift();
    if (lines.length && lines[lines.length - 1].trim() === fence) lines.pop();
  }
  const prompt = lines.join("\n").trim();
  return { version, prompt: prompt ? prompt + "\n" : null };
}

/** Downloads SETUP-PROMPT.md for the given channel and reads it. Rejects on a network error or a bad file. */
export async function download(ch = channel()) {
  const branch = normalizeChannel(ch);
  const res = await fetch(sourceUrl(branch));
  if (res.status === 404) throw new Error(`Branch "${branch}" was not found on GitHub (404)`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const setup = parseSetup(await res.text());
  if (setup.version == null) throw new Error("SETUP-PROMPT.md has no version line");
  return setup;
}

/**
 * Downloads the release notes of version `n` (`whats-new/<n>.md`).
 * Resolves with the markdown text, or null when the file does not exist (404).
 * Rejects on a network error or another HTTP status.
 */
export async function downloadNotes(n, ch = channel()) {
  const res = await fetch(notesUrl(n, ch));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const text = String(await res.text()).replace(/\r\n/g, "\n").trim();
  return text || null;
}

/** The versions that have notes (`whats-new/index.json`). An empty list when the file is missing or cannot be read. */
export async function downloadNotesIndex(ch = channel()) {
  try {
    const res = await fetch(notesIndexUrl(ch));
    const list = res.ok ? JSON.parse(await res.text()) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * The version of the last run of the prompt on this machine: the `version`
 * of `data/herdr-mods-setup.json`, as text ("1.0.0", or "300" from a run before
 * 1.0.0). 0 when the file or the field is missing.
 */
export async function installedVersion() {
  const v = (await readRecord())?.version;
  return v && parseVersion(v) ? String(v) : 0;
}

/**
 * The record of the last setup run, `data/herdr-mods-setup.json`:
 * `{ repo, commit, version, date, items: {name: app folder}, files: {mod: {path: hash}} }`.
 * Null when the file is missing or is not valid JSON.
 */
export async function readRecord() {
  try {
    const text = await readTextFile(recordPath());
    const record = text ? JSON.parse(text.replace(/^﻿/, "")) : null;
    return record && typeof record === "object" ? record : null;
  } catch {
    return null;
  }
}

/**
 * Downloads the README of an app folder. Resolves with the markdown text, or
 * null on 404. Rejects on a network error or another HTTP status.
 */
export async function downloadReadme(app, ch = channel()) {
  const res = await fetch(readmeUrl(app, ch));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return String(await res.text()).replace(/\r\n/g, "\n");
}

/** Writes the prompt to `data/herdr-mods-setup-prompt.md` and returns the path. */
export async function writePrompt(prompt) {
  const path = promptPath();
  const old = await readTextFile(path);
  await writeTextFile(path, prompt, old);
  return path;
}

/**
 * The state that every copy shares:
 * `channel` (the branch that `remote` came from; missing means "main"),
 * `remote` (the version on GitHub), `checkedAt` (ms), `startedAt` (ms), `error`,
 * `skipped` (a version that the person chose to skip), `notified`
 * (the last version that got a toast), `tab` (the last tab that the person
 * clicked) and `newsSeen` (the last version whose notes the dialog showed).
 * Before the first write, the state of the old `mods-update` mod is used.
 */
export const state = () => shared(MOD) ?? shared(OLD_MOD) ?? {};
export const setState = (patch) => setShared(MOD, { ...state(), ...patch });

/** True when GitHub has a version newer than the last run here and the person did not skip it. */
export function updateAvailable(local, ch = channel()) {
  return isUpdateAvailable(state(), local, ch);
}
