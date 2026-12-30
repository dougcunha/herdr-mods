# SemVer for the kit, with a beta that prepares the next minor version

`main` and `beta` shared 1 counter. A hotfix on `main` had to take a number above the beta, so the promotion of that beta made the number of `main` go down, and people on the stable channel did not see the update. The kit now uses SemVer. A hotfix is `1.0.1`, the beta is `1.1.0-beta.K`, and `1.0.1 < 1.1.0-beta.K < 1.1.0` always holds, so neither channel takes a number of the other.

A hotfix starts at `main` and goes into `beta` by merge at once. The whole beta is promoted, not single features. `tools/release.mjs` does these steps in temporary worktrees and does not push.

## Considered Options

- **`312`, `312.1`, `313-beta.1`:** It continues the old numbers and needs no choice of major or minor. Rejected for the format that people know.
- **Dates:** Rejected. A date does not say if a version is a hotfix, or which release a beta prepares.
- **Cherry-pick between the branches:** Rejected. Git does not record that both branches have the fix, and the next merge can conflict.
- **Promote single features:** Rejected. The branches stay different for a long time, and each promotion is a new combination that nobody tested.
- **A person who leaves the beta waits for the next stable version:** This is still possible, but the hub also offers **Return to stable**, so that a person can leave a bad beta at once.

## Consequences

- Major means that the person must do something by hand. All other promotions are minor.
- `SETUP-PROMPT.md` keeps `herdr-mods-setup-version: 312` forever. A `mods-hub` from before 1.0.0 reads only that number, sees 1 last update, and reads the new line after it.
- The versions are not 1 number after the other, so `whats-new/index.json` lists the ones that have notes.
- In a record from before 1.0.0, 301 to 311 count as a beta of 1.1.0, because these numbers existed only on `beta`. Every other number is older than 1.0.0.
- A feature that is not ready delays the promotion, or must leave `beta` first.
- Data that a beta wrote stays after a return to stable. An older mod may not read it, so the setup prompt makes a backup first.
