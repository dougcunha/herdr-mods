// Local list filters use display names across the projects linked to a space.
export const facets = { components: "Components", fixVersions: "Fix versions" };

export function optionsFor(issues, field, selected) {
  const counts = new Map(selected.map(name => [name, 0]));
  for (const issue of issues) {
    if (issue.parentOnly) continue;
    for (const name of new Set(issue.fields[field] ?? [])) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, count]) => ({ id: name, name, note: String(count) }));
}

export function matchesFacets(issue, selection) {
  return Object.keys(facets).every(field => !selection[field]?.length ||
    issue.fields[field]?.some(name => selection[field].includes(name)));
}

// Match site-specific field names without relying on a particular customfield id.
export function releaseFields(fields) {
  return fields.filter(f => /^release(title|notes?)$/i.test(String(f.name ?? "").replace(/[\s_-]/g, "")));
}
