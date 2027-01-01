// Local batch persistence under `~/.config/herdr-app/data/pilot/`.
// Uses readTextFile/writeTextFile so writes stay safe on Windows junctions and PowerDock.

import { appHome, readTextFile, writeTextFile, shared, setShared } from "herdr";
import * as fs from "fs/promises";
import { KEY_PILOT_REV, KEY_PILOT_ACTIVE_KEYS, SCHEMA_VERSION, historySelection, archiveBatch, unarchiveBatch, batchIndexEntry, collectActiveDedupeKeys, createBatch, nextBatchCode, keepAgentLists } from "./model.js";

const MOD = "pilot";
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const safeId = (id) => String(id ?? "batch").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "batch";

export const pilotDataDir = () => `${slash(appHome())}/data/${MOD}`;
export const batchesDir = () => `${pilotDataDir()}/batches`;
export const indexPath = () => `${batchesDir()}/index.json`;
export const batchPath = (id) => `${batchesDir()}/${safeId(id)}.json`;

export async function makeFolder(dir) {
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
}

async function readJson(filePath) {
  const raw = await readTextFile(filePath).catch(() => null);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function writeJson(filePath, value) {
  const parent = filePath.slice(0, filePath.lastIndexOf("/"));
  await makeFolder(parent);
  const before = await readTextFile(filePath).catch(() => null);
  await writeTextFile(filePath, JSON.stringify(value, null, 2) + "\n", before);
}

function bumpRev() {
  const cur = Number(shared(KEY_PILOT_REV)) || 0;
  setShared(KEY_PILOT_REV, cur + 1);
}

export async function loadIndex() {
  const idx = await readJson(indexPath());
  if (!idx || typeof idx !== "object") {
    return { schemaVersion: SCHEMA_VERSION, stagingBatchId: null, batches: [] };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    stagingBatchId: idx.stagingBatchId || null,
    batches: Array.isArray(idx.batches) ? idx.batches : [],
  };
}

export async function saveIndex(idx) {
  await writeJson(indexPath(), {
    schemaVersion: SCHEMA_VERSION,
    stagingBatchId: idx.stagingBatchId || null,
    batches: Array.isArray(idx.batches) ? idx.batches : [],
  });
}

export async function loadBatch(id) {
  if (!id) return null;
  return await readJson(batchPath(id));
}

export async function loadAllBatches() {
  const idx = await loadIndex();
  const out = [];
  for (const entry of idx.batches) {
    const b = await loadBatch(entry.id);
    if (b?.id) out.push(b);
  }
  return out;
}

export async function saveBatch(batch, { touch = true, syncShared = true } = {}) {
  if (!batch?.id) throw new Error("Batch is missing id.");
  if (touch) batch.updatedAt = new Date().toISOString();
  keepAgentLists(batch, await loadBatch(batch.id));
  await writeJson(batchPath(batch.id), batch);

  const idx = await loadIndex();
  const entry = batchIndexEntry(batch);
  const pos = idx.batches.findIndex((b) => b.id === batch.id);
  if (pos >= 0) idx.batches[pos] = entry;
  else idx.batches.unshift(entry);
  if (batch.isStaging && batch.status === "draft") idx.stagingBatchId = batch.id;
  else if (idx.stagingBatchId === batch.id && batch.status !== "draft") idx.stagingBatchId = null;
  await saveIndex(idx);

  if (syncShared) {
    const all = await loadAllBatches();
    setShared(KEY_PILOT_ACTIVE_KEYS, collectActiveDedupeKeys(all));
    bumpRev();
  }
  return batch;
}

/** Change a few fields of the file. The rest stays as the Orchestrator agent or the supervisor last wrote it. */
export async function patchBatch(id, patch) {
  const fresh = await loadBatch(id);
  if (!fresh) throw new Error("The batch file is missing.");
  return await saveBatch(Object.assign(fresh, patch));
}

// Recheck the exact selection on disk and publish one index revision per operation.
export async function updateHistory(ids, archived, action) {
  if (!ids.size || !["delete", archived ? "restore" : "archive"].includes(action)) {
    throw new Error("Invalid history action.");
  }
  const idx = await loadIndex();
  const targets = [];
  for (const entry of historySelection(idx.batches, ids, archived)) {
    const batch = await loadBatch(entry.id);
    if (batch?.id === entry.id) targets.push(batch);
  }
  if (historySelection(targets, ids, archived).length !== ids.size) {
    throw new Error("The selection changed. Review the list and try again.");
  }
  const updated = new Map();
  try {
    if (action !== "delete") {
      for (const batch of targets) {
        if (archived) unarchiveBatch(batch);
        else archiveBatch(batch);
        await writeJson(batchPath(batch.id), batch);
        updated.set(batch.id, batchIndexEntry(batch));
      }
    }
    const latest = await loadIndex();
    latest.batches = action === "delete"
      ? latest.batches.filter(b => !ids.has(b.id))
      : latest.batches.map(b => updated.get(b.id) || b);
    await saveIndex(latest);
    if (action === "delete") {
      let remaining = 0;
      for (const id of ids) {
        try { await fs.unlink(batchPath(id)); } catch { remaining++; }
      }
      if (remaining) throw new Error("Removed from history, but " + remaining + " batch files could not be deleted.");
    }
  } finally {
    bumpRev();
  }
}

export async function deleteBatch(batchId) {
  const idx = await loadIndex();
  idx.batches = idx.batches.filter((b) => b.id !== batchId);
  if (idx.stagingBatchId === batchId) idx.stagingBatchId = null;
  await saveIndex(idx);
  await fs.unlink(batchPath(batchId)).catch(() => {});
  const all = await loadAllBatches();
  setShared(KEY_PILOT_ACTIVE_KEYS, collectActiveDedupeKeys(all));
  bumpRev();
}

export async function ensureStagingBatch() {
  const idx = await loadIndex();
  if (idx.stagingBatchId) {
    const cur = await loadBatch(idx.stagingBatchId);
    if (cur && cur.status === "draft") return cur;
  }
  const all = await loadAllBatches();
  const existing = all.find((b) => b.isStaging && b.status === "draft");
  if (existing) {
    idx.stagingBatchId = existing.id;
    await saveIndex(idx);
    return existing;
  }
  const staging = createBatch({ code: nextBatchCode(all), title: "Staging", isStaging: true, autoMergePr: shared("pilot.autoMergePr") === true, selfImprovement: shared("pilot.selfImprovement") === true });
  await saveBatch(staging);
  return staging;
}

export async function syncActiveKeysFromDisk() {
  const all = await loadAllBatches();
  const keys = collectActiveDedupeKeys(all);
  setShared(KEY_PILOT_ACTIVE_KEYS, keys);
  return { batches: all, activeKeys: keys };
}
