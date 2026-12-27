// What command-ui.js needs from its mod.
export const MOD = "agent-cards"; // folder name under ~/.config/herdr-app/mods
/** An icon of this mod, or a path of an icon of another mod. */
export const icon = (name) => (name.includes("/") ? name : `mods/${MOD}/${name}.svg`);
export const stop = (_e, cx) => cx.stop_propagation();
