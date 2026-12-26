// The settings of the mod (the Settings tab of PowerMods) and the Jev providers.

import { shared, appHome } from "herdr";

export const MOD = "handoff";

/** The Jev providers: the address, the variable that holds the key, and the model. */
export const PROVIDERS = {
  typesafe: { name: "TypeSafe", url: "https://api.typesafe.ai/v1/systemone", keyEnv: "TYPESAFE_API_KEY", model: "jev-latest" },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/api/v1/systemone", keyEnv: "OPENROUTER_API_KEY", model: "jev-latest" },
  "opencode-zen": { name: "OpenCode Zen", url: "https://opencode.ai/zen/v1/systemone", keyEnv: "OPENCODE_API_KEY", model: "jev-1.13" },
  "opencode-go": { name: "OpenCode Go", url: "https://opencode.ai/zen/go/v1/systemone", keyEnv: "OPENCODE_API_KEY", model: "jev-1.16" },
  custom: { name: "Custom", url: "", keyEnv: "", model: "jev-latest" },
};

const text = (key) => { const v = shared(key); return typeof v === "string" ? v.trim() : ""; };

/** The Jev request settings, or null when the person did not choose a provider. The mod never holds the key. */
export function jevSettings() {
  const p = PROVIDERS[shared("handoff.jev")];
  if (!p) return null;
  const limit = Number(shared("handoff.maxTokens"));
  return {
    name: p.name,
    url: text("handoff.jevUrl") || p.url,
    keyEnv: text("handoff.jevKeyEnv") || p.keyEnv,
    model: text("handoff.jevModel") || p.model,
    maxTokens: Number.isFinite(limit) && limit >= 5000 ? limit : 40000,
  };
}

/** The headless agent that writes an Agent Handoff. */
export function writerSettings() {
  const agent = shared("handoff.writer") === "codex" ? "codex" : "claude";
  const model = text("handoff.writerModel") || (agent === "claude" ? "sonnet" : "");
  return { agent, model, label: `${agent === "codex" ? "Codex" : "Claude"}${model ? ` (${model})` : ""}` };
}

export const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const modFolder = () => `${slash(appHome())}/mods/${MOD}`;
export const dataFolder = () => `${slash(appHome())}/data/${MOD}`;
