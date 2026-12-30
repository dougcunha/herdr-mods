// Wrap only the terminal blocks. Keep the user's other blocks, options, ids and sizes.
export function integrate(root, name) {
  function panel(node, source, closable = false) {
    const { content, ...outer } = node;
    const stack = node.id + "-view-mode";
    const mod = part => ({ mod: "agent-chat", props: { part, source, stack, ...(closable ? { close: node.id } : {}) } });
    return { ...outer, type: "column", resizable: false, children: [
      { id: node.id + "-switch", type: "block", size: { px: 34 }, content: mod("switch") },
      { id: stack, type: "stack", active: stack + "-terminal", children: [
        { id: stack + "-terminal", type: "block", content },
        { id: stack + "-chat", type: "block", content: mod("transcript") }
      ] }
    ] };
  }
  function visit(node) {
    if (node.type === "block") {
      if (name === "agent-wall" && node.id === "wall" && node.content.mod === "agent-wall") {
        return { id: "wall-body", type: "row", min: node.min, children: [
          node, panel({ id: "wall-detail", type: "block", size: { px: 550 }, min: 260, hidden: true, content: { agent: "focused" } }, "agent", true)
        ] };
      }
      if (name === "kanban" && node.id === "detail" && node.content.agent === "focused") return panel(node, "agent", true);
      if (node.content.tab === "active" && ((name === "kanban" && node.id === "tabs-view") ||
          (name === "main-dock" && node.id === "main"))) return panel(node, "tab");
    }
    if (node.id !== "wall-body" && node.children) node.children = node.children.map(visit);
    return node;
  }
  return visit(root);
}
