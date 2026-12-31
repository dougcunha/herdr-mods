// Local list filters use display names across the projects linked to a space.
export const facets = { status: "Status", components: "Components", fixVersions: "Fix versions" };

// The status is one object ({ name }); the other fields are lists of names.
function namesOf(issue, field) {
  const value = issue.fields[field];
  return Array.isArray(value) ? value : value?.name ? [value.name] : [];
}

// A saved filter is a list of names, or { not: names } when it hides them.
export function savedFacet(value) {
  return value?.not ? { names: value.not, exclude: true } : { names: value ?? [], exclude: false };
}

export function facetValue(names, exclude) {
  return !names.length ? null : exclude ? { not: names } : names;
}

export function optionsFor(issues, field, selected) {
  const counts = new Map(selected.map(name => [name, 0]));
  for (const issue of issues) {
    if (issue.parentOnly) continue;
    for (const name of new Set(namesOf(issue, field))) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, count]) => ({ id: name, name, note: String(count) }));
}

export function matchesFacets(issue, selection, excluded = {}) {
  return Object.keys(facets).every(field => !selection[field]?.length ||
    namesOf(issue, field).some(name => selection[field].includes(name)) !== Boolean(excluded[field]));
}

// Match site-specific field names without relying on a particular customfield id.
export function releaseFields(fields) {
  return fields.filter(f => /^release(title|notes?)$/i.test(String(f.name ?? "").replace(/[\s_-]/g, "")));
}
