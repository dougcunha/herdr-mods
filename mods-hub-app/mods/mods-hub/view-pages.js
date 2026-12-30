// The pages of the PowerMods dialog that show text and agents: What's new, the README of a mod, and Update.

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { state, noteVersions, channel, stateMatchesChannel } from "./setup.js";
import { glyph } from "./icons.js";
import { emptyState, ico, spinner, textButton, tint } from "./ui.js";

/** Markdown in a box that fills the page. A new id when the text changes makes the view draw the new text. */
function textPage(t, id, markdown) {
  return div().w_full().flex_1().min_h(0).p(16).rounded(10).bg(t.background).border_1().border_color(t.border).text_size(13)
    // The mouse selects text here: the dialog must not take the keyboard, or Ctrl+C copies nothing.
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(TextView.markdown(`${id}-${markdown.length}`, markdown).scrollable(true).selectable(true).size_full());
}

/** The README of an app folder. */
export function renderReadme(t, rd) {
  if (rd.loading) return div().w_full().flex_1().child(emptyState(t, "book", "Loading…"));
  if (rd.error) return div().w_full().flex_1().child(emptyState(t, "alert", `Could not download the README: ${rd.error}`, t.blocked));
  return textPage(t, `mh-readme-${rd.app}`, rd.text);
}

/** The "What's new" page: the notes of each version, newest first. */
export function renderNews(t, view) {
  const ch = channel(), s = state(), matched = stateMatchesChannel(s, ch);
  const remote = matched ? s.remote : null, page = div().w_full().flex_1();
  if (view.local == null || (remote == null && (view.checking || !matched))) return page.child(emptyState(t, "sparkles", "Checking GitHub…"));
  if (remote != null && view.notesIndex?.key !== `${ch} ${remote}`) return page.child(emptyState(t, "sparkles", "Loading the release notes…"));
  const versions = noteVersions(view.local, remote, view.notesIndex?.list);
  if (!versions.length) return page.child(emptyState(t, "alert", "Could not check GitHub, so the release notes are not known.", t.blocked));
  const parts = versions.map((n) => {
    const note = view.notes.get(n);
    const body = !note || note.loading ? "*Loading…*"
      : note.error ? `*Could not download the notes: ${note.error}*`
      : note.text ?? "*No notes for this version.*";
    return `## Version ${n}\n\n${body}`;
  });
  return textPage(t, `mu-notes-${versions.join("-")}`, parts.join("\n\n"));
}

/**
 * The Update page: what the agent does, and 1 card for each installed agent. `width`: the width of the body.
 * `back`: the stable version that a person with a newer beta can go back to, or null.
 */
export function renderUpdate(t, view, width, update, back = null) {
  const third = view.thirdUpdate, agents = view.agents;
  const ch = channel(), isBeta = ch !== "main", recBranch = view.record?.branch;
  const channelNote = third ? ""
    : isBeta
      ? " Updates come from the beta branch (switch back to main in Settings → Kit)."
      : "";
  const switchNote = !third && recBranch && recBranch !== ch
    ? ` Last setup ran from "${recBranch}" (v${view.local ?? "?"}); running an agent now will sync to "${ch}".`
    : "";
  const text = third
    ? `The agent that you choose updates only the third-party mod ${third}, with the rules of SETUP-PROMPT.md: `
      + "it backs up the folder, asks you before it replaces a file that you changed, applies the kit's patches again and records the new version."
    : back ? `You have the beta ${view.local}. The agent that you choose goes back to the stable version ${back}: it makes a backup, installs the stable mods `
      + "and removes the mods that only the beta has. Your data stays, but an older mod may not read data that the beta wrote. You can also do nothing: the next stable release updates this beta."
    : "The agent that you choose gets the prompt of SETUP-PROMPT.md in a new space. It installs the new mods and updates the ones "
      + `that you did not change. It asks you before it replaces a file that exists.${channelNote}${switchNote}`;
  const page = v_flex().id("mu-update").w_full().flex_1().min_h(0).gap(14).overflow_y_scrollbar()
    .child(h_flex().w_full().flex_none().p(14).gap(12).items_center().rounded(10).bg(tint(t.accent, "14")).border_1().border_color(tint(t.accent, "44"))
      .child(ico(third ? "puzzle" : "info", 18, t.accent))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.muted).child(text))
      .when(Boolean(third), (el) => el.child(textButton(t, "mu-third-cancel", "Update the kit instead", (cx) => { view.thirdUpdate = null; cx.notify(); })))
      .when(!third, (el) => el.child(textButton(t, "mu-channel-settings", isBeta ? "Channel: beta" : "Channel: main", (cx) => view.openSettings("mods-hub", cx), { icon: "sliders", tooltip: "Change update channel in Settings → Kit" }))))
    .child(div().flex_none().text_size(13).font_medium().child(third ? `Choose an agent to update ${third}`
      : back ? `Choose an agent to return to version ${back}`
      : update ? "Choose an agent to update the mods" : "Choose an agent to run the setup again"));
  if (agents == null) return page.child(h_flex().gap(8).items_center().text_size(12).text_color(t.dim).child(spinner(13, t.dim)).child("Looking for installed agents…"));
  if (!agents.length) return page.child(div().text_size(12).text_color(t.dim).child("No installed agent found. Herdr lists the agents of programs.json that have a \"run\" entry."));

  const columns = Math.max(1, Math.floor((width + 10) / 260)), cardWidth = Math.floor((width - 10 * (columns - 1)) / columns), rows = [], shown = agents.slice(0, 9);
  for (let i = 0; i < shown.length; i += columns) rows.push(shown.slice(i, i + columns));
  const card = (a, n) => {
    const busy = view.busy === a.key;
    return h_flex().id(`mu-agent-${a.key}`).w(cardWidth).flex_none().h(58).px(12).gap(11).items_center().rounded(10).cursor_pointer()
      .bg(busy ? t.selected : t.background).border_1().border_color(busy ? t.accent : t.border)
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => view.launch(a, cx))
      .child(programTile(t, a, 32))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).font_medium().child(a.name))
        .child(div().text_size(11).text_color(t.dim).child(busy ? "Starting…" : `Press ${n}`)))
      .child(busy ? spinner(14, t.accent) : ico("play", 13, t.dim));
  };
  return page
    .children(rows.map((row, r) => h_flex().w_full().flex_none().gap(10)
      .children(row.map((a, i) => card(a, r * columns + i + 1)))))
    .when(Boolean(view.launchError), (el) => el.child(h_flex().flex_none().gap(8).items_center().child(ico("alert", 14, t.blocked))
      .child(div().text_size(12).text_color(t.blocked).child(view.launchError))));
}

/** The tile of a program from knownAgents(): its icon on its tile color. */
export function programTile(t, program, size) {
  const px = Math.round(size * 0.56);
  const drawn = !program?.icon
    ? svg(glyph("bot")).size(px).text_color(t.foreground)
    : program.tint
      ? svg(program.icon).size(px).text_color(program.color ?? "#ffffff")
      : image(program.icon).size(px);
  return h_flex().size(size).flex_none().rounded(Math.round(size * 0.28)).items_center().justify_center()
    .bg(program?.tile ?? t.raised).border_1().border_color(tint("#ffffff", "14"))
    .child(drawn);
}
