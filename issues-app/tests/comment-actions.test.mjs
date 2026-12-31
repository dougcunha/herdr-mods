import test from "node:test";
import assert from "node:assert/strict";
import { changeComment, ownsComment, commentDraft, editRichComment } from "../mods/issues/comment-actions.js";

const comment = { id: "17", updated: "now", authorId: "me" };
const current = { ...comment, author: { accountId: "me" } };
const path = "/rest/api/3/issue/KIT-1/comment/17";
function fake(data = current, accountId = "me") {
  const writes = [];
  const call = async (site, url, body, as, method) => {
    if (method) return writes.push({ site, url, body, method });
    return url.endsWith("/myself") ? { accountId } : data;
  };
  return { writes, call };
}

test("only the signed-in author can edit or delete Jira comments", async () => {
  assert.ok(ownsComment("me", current));
  assert.equal(ownsComment(null, {}), false);
  assert.equal(ownsComment("other", current), false);
  for (const api of [fake(current, "other"), fake({ ...current, author: {} }), fake({ ...current, updated: "later" })]) {
    for (const kind of ["edit", "delete"]) {
      await assert.rejects(changeComment(api.call, "demo", "KIT-1", comment, kind, { content: [{}] }));
    }
    assert.deepEqual(api.writes, []);
  }
});

test("edits only send the body and deletes send no body", async () => {
  const api = fake();
  const body = { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Edited" }] }] };
  await changeComment(api.call, "demo", "KIT-1", comment, "edit", body);
  await changeComment(api.call, "demo", "KIT-1", comment, "delete");
  assert.deepEqual(api.writes, [
    { site: "demo", url: path, body: { body }, method: "PUT" },
    { site: "demo", url: path, body: undefined, method: "DELETE" },
  ]);
  assert.deepEqual(commentDraft(body).values, ["Edited"]);
});

test("formatted edits retain links, mentions and attachments without mutating cached content", () => {
  const marks = [{ type: "link", attrs: { href: "https://example.com" } }];
  const doc = { type: "doc", version: 1, content: [
    { type: "paragraph", content: [{ type: "text", text: "Before", marks }, { type: "mention", attrs: { id: "123" } }] },
    { type: "mediaSingle", content: [{ type: "media", attrs: { id: "abc" } }] },
  ] };
  assert.deepEqual(commentDraft(doc), { plain: false, values: ["Before"] });
  const edited = editRichComment(doc, ["After"]);
  assert.equal(edited.content[0].content[0].text, "After");
  assert.equal(doc.content[0].content[0].text, "Before");
  assert.deepEqual(editRichComment(edited, ["Before"]), doc);
});
