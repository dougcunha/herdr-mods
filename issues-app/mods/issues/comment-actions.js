// Keep the original ADF structure for formatted comments. Only text nodes are editable.
export function commentDraft(body) {
  const paragraphs = body?.content ?? [];
  const plain = paragraphs.every(p => p.type === "paragraph" && !p.marks?.length &&
    (p.content ?? []).every(n => n.type === "hardBreak" || (n.type === "text" && !n.marks?.length)));
  if (plain) {
    const value = paragraphs.map(p => (p.content ?? []).map(n => n.text ?? "\n").join("")).join("\n\n");
    return { plain, values: [typeof body === "string" ? body : value] };
  }
  const values = [];
  function visit(node) {
    if (node.type === "text") values.push(node.text);
    else node.content?.forEach(visit);
  }
  visit(body);
  return { plain, values };
}

export function editRichComment(body, values) {
  let index = 0;
  function edit(node) {
    if (node.type === "text") {
      const text = values[index++];
      if (!text?.trim() && text !== node.text) throw new Error("Keep some text in each formatted section.");
      return { ...node, text };
    }
    return node.content ? { ...node, content: node.content.map(edit) } : node;
  }
  return edit(body);
}

export function ownsComment(accountId, comment) {
  return Boolean(accountId && comment.author?.accountId === accountId && /^\d+$/.test(String(comment.id)));
}

export async function changeComment(call, site, key, comment, action, body) {
  if (!/^\d+$/.test(comment.id) || !["edit", "delete"].includes(action)) throw new Error("Invalid comment action.");
  const path = "/rest/api/3/issue/" + encodeURIComponent(key) + "/comment/" + comment.id;
  const [me, current] = await Promise.all([call(site, "/rest/api/3/myself"), call(site, path)]);
  if (!ownsComment(me?.accountId, current) || String(current.id) !== comment.id || me.accountId !== comment.authorId)
    throw new Error("You can only change your own comments.");
  if (current.updated !== comment.updated) throw new Error("This comment changed in Jira. Refresh the issue before trying again.");
  if (action === "delete") return call(site, path, undefined, undefined, "DELETE");
  if (!body?.content?.length) throw new Error("Type a comment.");
  return call(site, path, { body }, undefined, "PUT");
}
