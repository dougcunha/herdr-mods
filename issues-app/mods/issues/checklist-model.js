// Pure helpers of the checklist dialog. Zero herdr/gpui imports: tested with `node --test`.

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The open space on `folder` of machine `on`, or null. */
export function matchSpace(spaces, panes, folder, on = null) {
  const want = norm(folder);
  return spaces.find((s) => {
    if ((s.machine || null) !== (on || null)) return false;
    // Only live terminals: `s.folder` is where the space was made, not where it works now.
    const tabs = new Set((s.tabs ?? []).map((t) => t.id));
    return panes.some((p) => tabs.has(p.tab) && norm(p.cwd) === want);
  }) ?? null;
}

/** The small issue and page that an issue action needs, from a Jira issue page. */
export function slimActionIssue(site, key, page, toMarkdown) {
  const f = page?.fields ?? {};
  const named = (v) => (v ? { name: v.name ?? "" } : null);
  const fields = {
    summary: f.summary ?? key, issuetype: named(f.issuetype), status: named(f.status),
    priority: named(f.priority), labels: f.labels ?? [],
  };
  return {
    issue: { key, site, repo: "", url: `https://${site}/browse/${key}`, fields },
    slimPage: {
      fields: { ...fields, description: toMarkdown(f.description) || "(no description)" },
      extra: (page?.extra ?? []).map((x) => ({ name: x.name, ph: x.ph, text: x.text })),
    },
  };
}
