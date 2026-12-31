export const roles = {
  assignee: ["Assignee", "Any assignee", "Assigned to me", "Assigned to others", "Unassigned"],
  reporter: ["Reported by", "Any reporter", "Reported by me", "Reported by others", "No reporter"],
  testedBy: ["Tested by", "Any tester", "Tested by me", "Tested by others", "No tester"],
};

export function modesFor(field) {
  return ["any", "mine", "others", "none"].map((id, i) => ({ id, name: roles[field][i + 1] }));
}

export function testerFields(fields) {
  return fields.filter(d => /^tested\s+by$/i.test(String(d.name).trim())).map(d => d.id);
}

export function testers(fields, ids) {
  return ids.flatMap(id => [fields[id]].flat()).filter(Boolean).map(user => ({
    accountId: user.accountId, displayName: user.displayName ?? user.value ?? user.name ?? String(user),
    ...(user.avatarUrls?.["48x48"] && { pic: user.avatarUrls["48x48"] }),
  }));
}

// The testers that a list row shows: only while the issue is in test.
export function testersInTest(fields) {
  return /^in[\s_-]*test(ing)?$/i.test(fields.status?.name?.trim() ?? "") ? fields.testedBy ?? [] : [];
}

function usersFor(fields, field) {
  const value = fields[field];
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function peopleOptions(issues, field, selected) {
  const people = new Map(selected.map(p => [p.id, { ...p, count: 0 }]));
  for (const issue of issues) {
    if (issue.parentOnly) continue;
    const seen = new Set();
    for (const user of usersFor(issue.fields, field)) {
      const id = user.accountId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      people.set(id, { id, name: user.displayName || "Unknown user", count: (people.get(id)?.count ?? 0) + 1 });
    }
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name, count }) => ({ id, name, note: String(count) }));
}

export function matchesPeople(fields, me, filters) {
  return Object.entries(filters).every(([field, selection]) => {
    if (!selection) return true;
    const users = usersFor(fields, field);
    if (selection.mode === "none") return !users.length;
    const ids = users.map(u => u.accountId).filter(Boolean);
    if (selection.mode === "mine") return ids.includes(me);
    if (selection.mode === "others") return Boolean(me) && ids.length > 0 && !ids.includes(me);
    return selection.people.some(p => ids.includes(p.id));
  });
}

export function peopleLabel(field, selection) {
  const title = roles[field][0];
  if (!selection) return title;
  if (selection.mode === "people") {
    const name = selection.people[0].name;
    return title + " · " + (selection.people.length === 1 && name.length <= 18 ? name : selection.people.length);
  }
  return modesFor(field).find(m => m.id === selection.mode).name;
}

export function testerPeople(fields, ids) {
  const people = new Map();
  for (const id of ids) {
    for (const user of [fields[id]].flat()) {
      const name = user?.displayName ?? user?.value ?? user?.name ?? (typeof user === "string" ? user : "");
      if (name) people.set(user.accountId || name, {
        name, id: user.accountId ?? "", url: user.avatarUrls?.["48x48"] ?? "",
      });
    }
  }
  return [...people.values()];
}
