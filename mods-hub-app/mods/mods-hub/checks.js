// The 2 parts of the Settings page that start Node on this computer: the names of the environment variables
// (`env` of a text field) and the "test" setting (see fields.js).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, exec, shared } from "herdr";
import { ico, textButton } from "./ui.js";

let names = null; // the names of the environment variables of Herdr, never their values
const results = new Map(); // field id -> { busy } | { ok, text }, with `of`: the settings that the test used

/** Reads the names of the variables, when one of `fields` needs them. Without Node there are no suggestions. */
export async function loadEnvNames(fields) {
  if (!fields.some((f) => f.type === "text" && f.env)) return;
  const r = await exec("node", ["-p", "JSON.stringify(Object.keys(process.env))"], { timeout: 15000 }).catch(() => null);
  try { names = JSON.parse(r.stdout); } catch { names = null; }
}

/** The variables that exist and match the `env` pattern of a text field. */
export function envNames(f) {
  if (!f.env || !names) return [];
  try { const re = new RegExp(f.env, "i"); return names.filter((n) => re.test(n)).sort(); } catch { return []; }
}

const valuesOf = (f) => JSON.stringify(Object.fromEntries((f.keys ?? []).map((k) => [k, shared(k) ?? null])));

function start(id, f, cx) {
  if (results.get(id)?.busy) return;
  const of = valuesOf(f), done = (ok, text) => results.set(id, { of, ok, text });
  results.set(id, { of, busy: true });
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      const r = await exec("node", ["--no-warnings", `${appHome()}/${f.script}`, f.action, of], { timeout: 60000 });
      let answer = null;
      try { answer = JSON.parse(String(r.stdout).trim().split("\n").pop()); } catch { /* below */ }
      if (answer?.text && !answer.error) done(true, String(answer.text));
      else done(false, String(answer?.error ?? (String(r.stderr ?? "").trim().split("\n").pop() || `Node ended with code ${r.code}.`)));
    } catch (e) { done(false, `The test did not run. It needs Node.js 22.5 or newer. (${e?.message ?? e})`); }
    cx.notify();
  });
}

/** The button of a "test" setting, with the result of the last test. A change of the settings removes the result. */
export function renderTest(t, id, f) {
  const last = results.get(id), r = last && (last.busy || last.of === valuesOf(f)) ? last : null;
  const color = r?.ok ? t.ansi2 : t.blocked;
  return v_flex().w_full().gap(8)
    .child(h_flex().child(textButton(t, id, r?.busy ? "Testing…" : f.button ?? "Test", (cx) => start(id, f, cx), { tone: "primary", icon: "play", busy: Boolean(r?.busy) })))
    .when(Boolean(r?.text), (el) => el.child(h_flex().w_full().gap(7).items_start().text_size(12).text_color(color)
      .child(ico(r.ok ? "check" : "alert", 13, color)).child(div().flex_1().min_w(0).child(r.text))));
}
