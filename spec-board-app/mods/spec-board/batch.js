// The delete of many specs, one after the other (no Herdr imports so Node unit tests can import it).

/**
 * Removes `specs` with `remove(spec)`, one at a time. A failure does not stop
 * the others. `stillHere()` is read just before each remove: false stops the
 * loop (the board moved to another folder or machine, or the person canceled).
 * Returns { done: [spec], failed: [{ spec, error }], stopped }.
 */
export async function removeSpecs(specs, { remove, stillHere }) {
  const done = [];
  const failed = [];
  for (const spec of specs) {
    if (!stillHere()) return { done, failed, stopped: true };
    try {
      await remove(spec);
      done.push(spec);
    } catch (error) {
      failed.push({ spec, error });
    }
  }
  return { done, failed, stopped: false };
}
