import { canReply } from "./reply.js";

// Both the card header and its context menu use these actions in this order.
export function cardActions(a, { hidden, expanded, rename, duplicate }) {
  if (hidden) return [{ id: "restore", icon: "eye", label: "Show this agent again", active: true }];
  const actions = [];
  if (!a.demo) {
    if (!a.offline) actions.push({ id: "select", icon: "target", label: "Select for the bar buttons" });
    if (a.status === "idle" && canReply(a)) actions.push({ id: "reply", icon: "reply", label: "Reply" });
    if (a.wait) actions.push({ id: "notwait", icon: "check", label: "Not waiting" });
    if (a.tab && rename) actions.push({ id: "rename", icon: "pencil", label: "Rename the tab" });
    if (a.pane && duplicate) actions.push({ id: "clone", icon: "copy", label: "Duplicate this agent" });
    if (!a.sub) actions.push({ id: "pin", icon: "pin", label: a.pinned ? "Unpin" : "Pin to the top of its status", active: a.pinned });
    actions.push({ id: "hide", icon: "eye-off", label: "Hide this agent" });
  }
  if (a.status === "idle" && !a.asks) actions.push({
    id: "expand", icon: expanded ? "chevron-up" : "chevron-down", label: expanded ? "Show less" : "Show the last lines",
  });
  return actions;
}
