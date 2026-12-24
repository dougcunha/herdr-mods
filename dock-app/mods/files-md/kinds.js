// What a file is: its icon and color, its editor language, and whether it has a text preview.
export const isMarkdown = name => /\.(md|markdown|mdown|mkd|mdx)$/i.test(name);
export const isImage = name => /\.(png|jpe?g|gif|webp|bmp|svg|ico|tiff?)$/i.test(name);
export const isNonText = name => isImage(name) || /\.(zip|tar|gz|tgz|bz2|xz|7z|rar|nupkg|jar|pdf|exe|dll|so|dylib|bin|woff2?|ttf|otf|mp3|mp4|mov|avi|mkv|sqlite|db)$/i.test(name);


// File extension → the editor's language. The editor colors py, cs, rs, go, java, c, cpp, ruby, sql, php, lua,
// js, json, html, css, yaml and bash by those names (checked in the app); other names show as plain text.
// An extension that is not listed is passed as it is, so a language the editor learns later just works.
export const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml", jsonc: "json", jsonl: "json",
  md: "markdown", markdown: "markdown", mdown: "markdown", mkd: "markdown", mdx: "markdown",
  svelte: "html", vue: "html", htm: "html", xml: "html", csproj: "html", props: "html", xaml: "html",
  sh: "bash", zsh: "bash", ps1: "bash", psm1: "bash", dockerfile: "bash", h: "c", hpp: "cpp", cc: "cpp", cxx: "cpp",
  kt: "java", kts: "java", scala: "java", pyw: "py", rb: "ruby", scss: "css", sass: "css", less: "css" };
// File type → icon (mods/files-md/<icon>.svg) and its color: a theme color name, or a hex color that reads on light and dark themes.
const KINDS = [
  ["file-lock", "dim", /(\.lock|\.lockb|-lock\.(json|ya?ml)|^go\.sum)$/i],
  ["file-key", "#e07b39", /(^\.env(\..+)?|\.(env|pem|key|crt|cer|pfx|p12|pub))$/i],
  ["file-markdown", "ansi6", /\.(md|markdown|mdown|mkd|mdx)$/i],
  ["file-json", "#e07b39", /\.(json|jsonc|jsonl|json5)$/i],
  ["file-code", "ansi4", /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|py|pyw|cs|rs|go|java|kt|kts|scala|c|h|cc|cpp|cxx|hpp|rb|php|lua|swift|dart|html?|css|scss|sass|less|vue|svelte|xml|xaml|csproj)$/i],
  ["file-terminal", "ansi2", /\.(sh|bash|zsh|fish|ps1|psm1|bat|cmd)$/i],
  ["file-database", "ansi6", /\.(sql|sqlite3?|db|mdb|accdb|fdb|gdb)$/i],
  ["file-image", "ansi5", /\.(png|jpe?g|gif|webp|bmp|svg|ico|tiff?)$/i],
  ["file-table", "ansi2", /\.(csv|tsv|xlsx?|ods)$/i],
  ["file-archive", "ansi1", /\.(zip|tar|gz|tgz|bz2|xz|7z|rar|nupkg|jar)$/i],
  ["file-music", "ansi5", /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i],
  ["file-video", "ansi5", /\.(mp4|mov|avi|mkv|webm|m4v)$/i],
  ["file-font", "muted", /\.(woff2?|ttf|otf|eot)$/i],
  ["file-config", "muted", /(^\.[^.]+$|\.(ya?ml|toml|ini|cfg|conf|sln|props)$|^dockerfile$)/i],
  ["file-text", "muted", /\.(txt|log|rst|pdf|docx?)$/i],
];
export function kindOf(name, dir, open) {
  if (dir) return { icon: open ? "folder-open" : "folder", color: "#e0a526" };
  const [icon, color] = KINDS.find(k => k[2].test(name)) ?? ["file", "dim"];
  return { icon, color };
}
