// The Jev providers. The mod (settings.js) and the Node engine (run.mjs) read this file, so it imports nothing.
// It ends in .js because a mod cannot import .mjs; package.json tells Node that it is a module.

/** The address, the variable that holds the key, and the model of each provider. */
export const PROVIDERS = {
  typesafe: { name: "TypeSafe", url: "https://api.typesafe.ai/v1/systemone", keyEnv: "TYPESAFE_API_KEY", model: "jev-latest" },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/api/v1/systemone", keyEnv: "OPENROUTER_API_KEY", model: "jev-latest" },
  "opencode-zen": { name: "OpenCode Zen", url: "https://opencode.ai/zen/v1/systemone", keyEnv: "OPENCODE_API_KEY", model: "jev-1.13" },
  "opencode-go": { name: "OpenCode Go", url: "https://opencode.ai/zen/go/v1/systemone", keyEnv: "OPENCODE_API_KEY", model: "jev-1.16" },
  custom: { name: "Custom", url: "", keyEnv: "", model: "jev-latest" },
};

/**
 * The Jev request settings, or null when the person did not choose a provider. It never has the key.
 * get(key): the value of a shared key.
 */
export function resolveJev(get) {
  const p = PROVIDERS[get("handoff.jev")];
  if (!p) return null;
  const text = (key) => { const v = get(key); return typeof v === "string" ? v.trim() : ""; };
  const limit = Number(get("handoff.maxTokens"));
  return {
    name: p.name,
    url: text("handoff.jevUrl") || p.url,
    keyEnv: text("handoff.jevKeyEnv") || p.keyEnv,
    model: text("handoff.jevModel") || p.model,
    maxTokens: Number.isFinite(limit) && limit >= 5000 ? limit : 40000,
  };
}
