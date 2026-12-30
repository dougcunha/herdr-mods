// A live CLI receives file references via the same text channel as a reply.
export function withFiles(text, files, paths) {
  if (!files.length) return text;
  if (paths.length !== files.length) throw Error("Some attachments are missing.");
  const lines = files.map((file, i) => {
    const path = paths[i];
    if (typeof path !== "string" || !/^(?:[a-z]:[\\/]|\/)/i.test(path) || /[\x00-\x1f<>]/.test(path)) throw Error("Invalid attachment destination.");
    const name = file.name.replace(/[\[\]\x00-\x1f]/g, "_");
    return file.preview ? "![" + name + "](<" + path.replace(/\\/g, "/") + ">)" : name + ": " + path;
  });
  return [text, "Attached files (open these paths):", ...lines].filter(Boolean).join("\n");
}

export async function deliver(exec, target, text, files, verify, progress) {
  const paths = [];
  for (const file of files) {
    progress?.(paths.length + 1, files.length);
    await verify();
    const r = await exec("hc", ["put", "--json", target.address, file.path], { timeout: 90000 });
    if (r.code) throw Error("Could not send " + file.name + ". Check the connection and file size.");
    const result = JSON.parse(r.stdout);
    if (result.bytes !== file.size) throw Error("Incomplete transfer of " + file.name + ".");
    paths.push(result.path);
  }
  const body = withFiles(text, files, paths);
  await verify();
  return body;
}
