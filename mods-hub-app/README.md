# PowerMods (mods-hub)

The central dialog of this kit. A status bar item tells you when this repository has a new version of its mods. A click opens the **PowerMods** dialog: the installed mods, the release notes, and an agent that updates the kit.

Before version 5 of the setup, this mod was `mods-update`. The setup prompt moves an installed `mods-update` to `mods-hub` (see "Move from mods-update").

![The Update mods button in the status bar](preview-status.png)

![The Mods page of the dialog](preview-src.png)

## The status bar item

1. The mod downloads [`SETUP-PROMPT.md`](../SETUP-PROMPT.md) from GitHub when it starts, and again every 6 hours.
2. It reads the version in this line of that file: `<!-- herdr-mods-version: 1.0.0 -->`. The line `herdr-mods-setup-version` above it is only for a `mods-hub` from before 1.0.0.
3. It reads the version of your last run of the prompt: the `version` field of `~/.config/herdr-app/data/herdr-mods-setup.json`. The agent writes this file at the end of a run. No file, or no field, counts as version 0.
4. If GitHub has a newer version, the item shows **Update mods**, and 1 toast tells you about it. Otherwise the item shows `mods v<N>` in a dim color. A beta version shows without `mods`, for example `1.1.0-beta.3`.
5. A click on the item (or on the toast) opens the dialog.

## The dialog

Open it with a click on the status bar item, with `ctrl-shift-h` (`cmd-shift-h` on macOS; the setup adds the key only when it is free), or with `mod.open:mods-hub` in the palette.

The gear button of the `kanban` and `tabs-dock` bars opens a menu with **Herdr settings** and **PowerMods**. **PowerMods** opens the dialog on its **Settings** tab, on the row of that bar. The gear of the `skill-bundles` panel opens the row of Skill Bundles.

The dialog takes 84% of the width and 88% of the height of the window. The 5 pages are at the left, with the state of the kit below them (the version, **Check now** and, when GitHub has a newer version, **Update mods** and **Skip**). In a narrow window, the left column shows icons only, and the details of a mod take the place of the list.

When an update is available and you did not see its notes yet, it opens on **What's new**. Otherwise it opens on the last page that you clicked, or on **Mods**.

### Mods

The mods of `~/.config/herdr-app/mods/`, 1 card for each mod. The buttons at the top show 1 kind at a time:

- **Kit:** the mods of this repository. A mod is from the kit when its folder has a `kit.json`, or when the setup record lists it.
- **Third-party:** `markdown-reader`, `markdown-reader-pane` and `insights`, which the setup prompt installs.
- **Manual:** any other mod that you installed.
- **Herdr:** the mods that Herdr installs and updates (`installed.json`).

The search field searches the names and the descriptions of all kinds.

A card shows the icon, the name, the description, a switch, and its state: **Error** (the folder has a `*.error` file), **Off**, **Update**, **N changed**, **Unchanged** or **Up to date**. A click on a card shows its details at the right:

- The whole description, and the buttons **Settings**, **README** (downloaded from GitHub, in the dialog; the arrow or Backspace goes back) and **GitHub**.
- The files that changed, the files that are missing, and the files that exist only on this computer. The mod compares each installed file with the hash that the setup prompt wrote in the record. The difference between CRLF and LF does not count. Images, fonts and sounds are not compared.
- The text of each `*.error` file.

A setup run before version 5 wrote no hashes. Then the page tells you to run the setup again.

#### Turn a mod off

Each mod that is not from Herdr has an on/off switch on its card. A mod that is off has a dim icon and an **Off** label. Nothing is deleted: turn it on again and everything comes back.

- The list of off mods is the shared key `herdr-mods.disabled` (mod folder names).
- The bars of the `main-dock` (`tabs-dock`) and `kanban` layouts show no button of a `dock/panels.json` entry whose mod is off. They hide the blocks of an off mod in their layout (`"hidden": true`): the sidebar section and the status bar item of `tokenhound`, the status bar items of `skill-bundles`, `repo-launcher-status` and `agent-resume`, and the side panels. A side panel or a panel dialog that shows the mod closes.
- A replacement mod gives its block back to Herdr's own mod while it is off: `space-deck` → `spaces`, `files-md` → `files`, `git-client` → `changes`.
- Each kit mod draws nothing while it is off, closes its dialog (a key that opens it does nothing) and skips its timed work. A block that is hidden before it shows never starts, so after a restart an off mod does no work at all.
- Buttons of other mods follow too: the pencil of the Kanban and agent cards (`tab-namer`), the + of `space-deck` (`repo-launcher`) and **Open in Image Viewer** of `files-md` (`image-viewer`).
- A part of another mod has no switch: it goes on and off with that mod (`"partOf"` in its `kit.json`, or in `third.js`). `repo-launcher-status` goes with `repo-launcher`, `files-md-menu` with `files-md`, and `markdown-reader-pane` with `markdown-reader`.
- `agent-cards` keeps its own setting: its switch writes `agent-cards.enabled`, the same as **Agent cards** in the Settings tab.
- `mods-hub`, `tabs-dock` and `kanban` are always on: they draw this dialog and the bars.

Only the bars of the kit edit the layouts, and each bar edits only its own layout. In another layout of yours, a block of an off mod draws nothing but keeps its place.

#### Turn off a third-party or manual mod

These mods do not read the off list, so the hub also **parks** their files: `mod.json` and `main.js` move to `mod.json.off` and `main.js.off`, and stubs take their place. The code of the mod does not run, its palette entries and link rules go away, and a key that opens it does nothing. An open tab or pane of the mod says that it is off. The switch puts the original files back. The other files of the folder do not change.

While a mod is off, the dialog does not offer its update, and the setup prompt leaves its folder as it is.

#### Uninstall a third-party or manual mod

**Uninstall…** in the details of the mod asks first, and tells you what goes away with it. Then the hub:

1. Removes its buttons from `dock/panels.json`, its keys from `keys.json`, and its blocks and link rules from the layouts.
2. Moves its folder to `~/.config/herdr-app/backups/mods-hub-uninstall-<mod>-<date and time>/mods/`. A part of the mod (`markdown-reader-pane`) goes with it.
3. Closes its open tabs and panes.
4. Removes it from the setup record. A mod of the setup prompt goes to `declined`, so the next run does not install it again.

The backup folder also has a copy of each file that changed. If a step fails (for example, a program has a file of the folder open), everything goes back to its place and a message tells you why. The data of the mod in `data/<mod>/` stays.

To put a mod back, copy its folder from the backup to `~/.config/herdr-app/mods/` (`mod.json` first, `main.js` last) and copy the entries that you want from the backup files.

A kit mod has no **Uninstall**: turn it off.

#### Updates of third-party mods

Once a day, the mod asks GitHub's public API for the last commit that changed the folder of each installed third-party mod (`GET /repos/<owner>/<repo>/commits?path=<mod folder>&per_page=1`, no token). It compares that commit with the version that the setup recorded in `third.<mod>` of `data/herdr-mods-setup.json` (`tools/record-third-party.mjs` writes it). On the **Third-party** list:

- A card with a newer commit on GitHub has an **Update** label. The dialog opens on this list when a third-party mod has an update and the kit has none.
- A click on a card shows the installed commit and the newest one (date and title), the files that were not as on GitHub at the setup run (the kit's Esc patches, or your changes), and the files that changed after the run.
- **Update with an agent** opens the **Update** page for that mod. The agent that you choose does only the section "Update a third-party mod" of the setup prompt: back up, ask before it replaces your changes, copy, apply the kit's patches again, record the new version. **Compare** and **GitHub** open the browser.
- A mod with no recorded version shows "Version not recorded" and **Update and record with an agent**. A setup run of version 9 or later records every installed third-party mod.

The status item shows `↑N` in the accent color next to `mods vN` when N third-party mods have an update; its tooltip names them. A mod that is off does not count. The kit's **Update mods** button and toast stay for the kit only.

### Settings

The settings of the kit mods in one place. At the left: **Kit** (the settings of the whole kit), then 1 row per installed kit mod with settings. At the right: the settings of the chosen row, 1 card for each setting, in 2 columns when the window is wide. A change is saved at once, and the mod shows it at once. The dialog opens on the last row that you chose.

The filter field above the rows searches the settings of all mods. Type 1 or more words: each word must be in the name of the setting, its hint, its options or the name of its mod. The left column then shows only the mods with matches, with the number of matches. The right column shows all matches, under the name of their mod. Click a mod at the left to clear the filter and show all its settings. Click × to clear the filter.

- **Kit:** the language of the Kanban, Dock and Cleanup Dash bars (or **Each layout decides**: the `lang` prop of each layout), the **Update channel** (`Stable (main)` by default, or `Beta (beta)`), and the shortcut of PowerMods.
- **agent-resume:** Auto resume, Shell wait, Toast, Agents without a hook.
- **git-client:** the diff view (Unified or Split) and the AI commit message (program, model, format, extra instructions).
- **git-dash:** the repository folders and Fetch on refresh.
- **kanban:** button density, cards, the Waiting column, column width, where panels open.
- **Repo Launcher:** Reuse open space, Open there as, the shortcut, and a button that opens the launcher for its folders, agent arguments and accounts.
- **Dock tabs:** button density and where panels open (the same values as in Kanban).

Some text fields take the name of an environment variable (**handoff**). The variables that exist show above the field: click one to use it. A **Test** button runs the test program of its mod with the settings, and shows the result.

Each mod also keeps its own controls, so it works without the hub. The list of settings of a mod is in the `settings` field of its `kit.json`.

A shortcut field writes the `global` section of `~/.config/herdr-app/keys.json`. **Change**, then press the new keys. When the keys run another action, the dialog asks before it replaces it. A new key removes the other keys of the same action, also the macOS key.

### Worktrees

The last worktrees that PowerMods Core (`powermods-core`) made or removed: the branch, the repository, the state, the folder and the number of copied files. A click on a row shows the output of the setup and **Show the space**. **Clear the finished ones** keeps only the running ones. **Setup commands…** opens the dialog of the core. The tab shows only while the core runs. A click on the `ModsCore` status bar item opens this tab.

### What's new

The release notes of each version after your last run, newest first. The mod reads the list of versions in [`whats-new/index.json`](../whats-new) and downloads `whats-new/<version>.md`. It leaves out the betas of a version that is stable now: the notes of the stable version sum them up. When you have the newest version, the tab shows the notes of that version.

### Update

The agents that are installed on this computer. When you choose an agent (a click, or `1` to `9`), the mod downloads `SETUP-PROMPT.md` again and takes the prompt from it: the text between `<!-- prompt-start -->` and `<!-- prompt-end -->`, without the code fence. It writes the prompt to `~/.config/herdr-app/data/herdr-mods-setup-prompt.md` and opens a new space, `Mods update`, in `~/.config/herdr-app`, with the agent and 1 short task: read that file and follow it.

The prompt finds out by itself what is installed. It installs the new mods, updates the files that you did not change, and asks you about the files that you changed.

### Check now and Skip

- **Check now** downloads `SETUP-PROMPT.md` and the release notes again, and asks GitHub for the third-party mods again. On the **Mods** page, it also reads the mods folder again.
- **Skip** hides the button until a newer version comes. The dialog still opens from the dim item.
- **Return to stable** shows when you have a beta and the **Update channel** is Stable. The agent makes a backup, installs the stable mods, removes the mods that only the beta has and keeps your data. An older mod may not read data that the beta wrote. You can also wait: the next stable version updates your beta.
- `herdr-app do mods-hub.check` checks GitHub from a shell (the status item must be on screen).
- `mods-hub.off-<mod>` and `mods-hub.on-<mod>` turn a mod off and on (not a mod of Herdr), and `mods-hub.open-<tab>` opens the dialog on a tab (`mods`, `settings`, `worktrees`, `news`, `update`). Bind them to keys in `keys.json`, or run them with `herdr-app do` (the status item must be on screen).

## Install

1. Copy `mods/mods-hub/` to `~/.config/herdr-app/mods/mods-hub/`. Copy `mod.json` first: without it, Herdr docks a stray copy of the mod in your layout. Copy `main.js` last.
2. Run `herdr-app check ~/.config/herdr-app/mods/mods-hub`.
3. Put the block in the status row of your layout, at the right end. Herdr's own layouts are read-only: clone one first (`herdr-app do layout.clone '{"name":"main","as":"my-main"}'`). If the layout has a `status-row` already, add only the last block to its `children`. Otherwise replace the `status` block with a row:

```json
{ "id": "status-row", "type": "row", "size": { "px": 28 }, "resizable": false,
  "children": [
    { "id": "status", "type": "block", "content": { "mod": "workspace-status" } },
    { "id": "mods-hub", "type": "block", "content": { "mod": "mods-hub" }, "size": { "px": 130 } } ] }
```

4. Optional: add `"ctrl-shift-h": "mod.open:mods-hub"` to the `global` section of `~/.config/herdr-app/keys.json`.

The `SETUP-PROMPT.md` prompt does these steps for the `main-dock` and `kanban` layouts.

### Move from mods-update

The setup prompt does this. By hand:

1. Install `mods-hub` (steps 1 and 2 above).
2. In each layout that has the block `{ "id": "mods-update", "content": { "mod": "mods-update" } }`, change both names to `mods-hub`.
3. Delete `~/.config/herdr-app/mods/mods-update/`.

The new mod reads the shared state of `mods-update` (the skipped version, the last check) until it writes its own.

## What it runs

- **Network:** 1 GET of `https://raw.githubusercontent.com/dougcunha/herdr-mods/<channel>/SETUP-PROMPT.md` (where `<channel>` is `main` by default, or `beta` when **Update channel** is set to Beta) at start, every 6 hours, on **Check now** and when you choose an agent. In the dialog: 1 GET of `whats-new/index.json` and 1 GET of `whats-new/<version>.md` for each version that the **What's new** tab shows (at most 10), and 1 GET of `<app>/README.md` when you open a README. Once a day and on **Check now**: 1 GET of `https://api.github.com/repos/<owner>/<repo>/commits?path=<mod folder>&per_page=1` for each installed third-party mod (4 at most; the limit without a token is 60 an hour).
- **Files:** it reads `data/herdr-mods-setup.json`, `installed.json`, and the files of the folders in `mods/` (to list them, read their `kit.json` and compare the kit files with their hashes). It writes `data/herdr-mods-setup-prompt.md`, and `keys.json` when you change a shortcut on the **Settings** page. When you turn a third-party or manual mod off or on, it writes `mod.json`, `main.js` and their `.off` copies in the folder of that mod. When you uninstall one, it writes `dock/panels.json`, `keys.json`, the layouts that name the mod, `data/herdr-mods-setup.json` and a folder in `backups/`. All in `~/.config/herdr-app`.
- **Settings:** the **Settings** tab writes the `shared()` keys that the `kit.json` files name (for example `kanban.density`, `agent-resume.config`, `git-dash.roots`, `herdr-mods.lang`). An object key keeps its other fields.
- **Programs:** `explorer`, `open` or `xdg-open` only when you click **Compare** or **GitHub**. `powershell` (Windows) or `mv` only when you uninstall a mod: it moves the folder. It starts the agent that you choose with the `space.new` command, with the `run` entry of that agent in Herdr's program table.
- **Shared state:** the key `mods-hub` holds the active `channel`, the version on GitHub, the time of the last check, the version that you skipped, the version that got a toast, the last tab that you clicked, the last row of the Settings tab, and the last version whose notes the dialog showed. Its field `third` holds the last commit of each third-party mod on GitHub, the errors and the time of that check. The **Worktrees** tab reads the key `powermods-core.jobs`, and **Clear the finished ones** writes it.

## Notes

- The first time an agent starts in `~/.config/herdr-app`, the agent can ask you to trust the folder. Claude Code does. The task stays in the queue: accept, and the agent starts the update.
- The agent does the update, not the mod. Read the plan of the agent before you accept it.
- The repository owner must make a version with `tools/release.mjs` when a mod, a layout or a theme changes. Otherwise the button does not show. The script also adds the release notes of that version.
