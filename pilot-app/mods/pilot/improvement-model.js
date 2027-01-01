// The part of the Orchestrator brief about learnings and instruction updates.
// Zero herdr/gpui imports: tested directly with `node --test`. The reasons are in docs/pilot/adr/004.

import { batchCode } from "./model.js";

/** The public repository of the kit: an issue about a defect of Pilot goes there. */
const KIT_REPO = "dougcunha/herdr-mods";
/** How many rules the Orchestrator proposes before it asks to continue. */
const RULES_PER_ROUND = 8;

/** How to change files that come from a Git remote. `prefix`: their folder inside the repository ("" or "a/b/"). */
function sendThroughGit(folder, prefix, code) {
  return [
    `The instruction files come from a Git remote. Never edit, commit, or switch branches in \`${folder}\`: every batch reads that folder.`,
    "",
    `1. Clone the remote into a new temporary folder, so that you start from its newest commit: \`git clone --depth 1 "<url>" "<temporary folder>"\`. The URL is the output of \`git -C "${folder}" remote get-url origin\`.`,
    `2. Edit \`${prefix}ORCHESTRATOR.md\` or \`${prefix}WORKER.md\` in the temporary folder. If \`${folder}\` has a version of the file that the remote does not have, tell the user.`,
    "3. Show the diff and ask the user one question: \"Open a PR\" or \"Push directly to `<default branch>`\".",
    `4. **PR:** create the branch \`pilot/rules-${code.toLowerCase()}-<topic>\`, commit, push, and run \`gh pr create\`. Give the link to the user. The user merges this PR: do not merge it and do not enable auto-merge, also when Auto-merge PR is ENABLED for the batch.`,
    `5. **Direct:** commit and run \`git push origin HEAD:<default branch>\`. If the remote rejects the push because it has new commits, delete the temporary folder and start again at step 1 with the same answer (at most 3 times). Never force-push. After the push, run \`git -C "${folder}" pull --ff-only\` if that folder is clean and on the default branch. If it is not, tell the user to update it.`,
    "6. Delete the temporary folder.",
  ];
}

/**
 * The lines of the section. instructions: { folder, hasRemote, prefix }, where `folder` has (or gets)
 * ORCHESTRATOR.md and WORKER.md.
 */
export function buildImprovementSection({ batch, batchFilePath, instructions }) {
  const { folder, hasRemote = false, prefix = "" } = instructions;
  const batchesFolder = String(batchFilePath).replace(/[\\/][^\\/]*$/, "");
  return [
    "## Learnings & Instruction Updates",
    "",
    "Your permanent rules are in these files. This brief has a copy of them from the start of the batch.",
    "",
    `- \`${folder}/ORCHESTRATOR.md\`: rules for you, the Orchestrator.`,
    `- \`${folder}/WORKER.md\`: rules that every worker follows, also in batches without an Orchestrator.`,
    "",
    "If a file does not exist, create it with its first rule. Do not change another file for a rule.",
    "",
    "### Learning log (always on)",
    "",
    `Append an entry to the top-level \`"learnings"\` array in \`${batchFilePath}\` when one of these things happens:`,
    "",
    "- `correction`: the user corrects you or asks you to orchestrate in another way.",
    "- `error`: the same error or obstacle occurs 2 times, or 1 time with much lost work.",
    "- `question`: a worker or the user must answer something that a permanent rule can settle.",
    "- `pilot-defect`: Pilot, PowerMods Core, or Herdr itself does something wrong.",
    "",
    "```json",
    '{ "id": "LRN-01", "at": "<ISO-8601>", "type": "correction", "taskKey": "<key or empty>", "summary": "<what happened, 1 sentence>", "evidence": "<short quote or fact>", "status": "logged", "rule": "", "file": "", "link": "" }',
    "```",
    "",
    "Write 1 entry per topic: when the topic is already there, add to its `evidence`. The `status` is `logged`, `applied` (the rule or the issue exists: fill `rule`, `file`, and `link`), or `declined` (the user said no: keep the `rule`). Never write secrets, tokens, or customer data.",
    "",
    "### Manual improvement (always on, explicit requests only)",
    "",
    "During the batch, change the instruction files ONLY when the user explicitly asks you to change your instructions, for example \"update your instructions to always ask before you delete a PRD\". Then:",
    "",
    "1. Follow the new behavior at once.",
    "2. Run **Write and send** (below) now for this rule. The request is the approval of the rule.",
    "3. Add a learning of the type `correction` with `status: \"applied\"`.",
    "",
    "Every other correction is NOT a request to change the files. Follow it in this batch, add a learning, and do not ask whether it must become permanent.",
    "",
    "### Self-improvement (after the final summary)",
    "",
    `The switch was **${batch?.selfImprovement ? "ON" : "OFF"}** at launch, but the user can change it during the batch. After you set the batch \`status: "done"\` and output the final summary, read \`selfImprovement\` in the Batch JSON again. If it is not \`true\`, stop there. Also do these steps when the user asks for them.`,
    "",
    `1. **Collect:** Review \`learnings\`, \`decisions\`, and this conversation: errors, retries, obstacles, and messages where the user corrected you. Add what is missing to \`learnings\`. Then read ONLY the \`learnings\` arrays of the other batch files in \`${batchesFolder}\` with a short script. Do not print the complete files.`,
    "2. **Select:** Keep an item only if a permanent rule can prevent the problem or save the question. An item that occurs in more than 1 task or batch is stronger. Leave out one-time facts, rules that the instruction files already have, and rules that the user declined before (unless there is new evidence). Put the strongest item first.",
    `3. **Ask:** Ask the user 1 question per rule with your question tool (\`AskUserQuestion\` in Claude Code takes up to 4 questions per call). If your agent has no question tool, send a numbered list and wait. Each question shows the exact text of the rule, the target file, and the evidence. The options are "Add the rule" and "Decline". If the user writes another text, use that text. After each ${RULES_PER_ROUND} rules, if there are more, ask first: "There are still X learnings identified. Do you want to continue?"`,
    "4. **Send:** If the user accepted 1 or more rules, run **Write and send** 1 time for all of them.",
    `5. **Defects of Pilot:** Do not write a rule that works around a \`pilot-defect\`. For each one, offer an issue in \`${KIT_REPO}\`. That repository is PUBLIC: leave out the names of customers, companies, and people, issue keys, private repository names, paths, and all other work data. First search for an issue about the same defect (\`gh issue list -R ${KIT_REPO} --state all --search "<words>"\`). Show the exact title and body to the user. Run \`gh issue create -R ${KIT_REPO}\` only after the user accepts that text.`,
    "6. **Record:** Update `status`, `rule`, `file`, and `link` of each learning in the Batch JSON.",
    "",
    "If step 2 leaves no rule and there is no defect, say that in 1 line and ask nothing.",
    "",
    "### Write and send",
    "",
    "Write a rule as 1 or 2 imperative sentences in the language of the file. Keep it general: no issue keys and no batch names. Put it in the section where it fits. Change a similar or contrary rule instead of adding a second one. If a rule contradicts **Mandatory Guardrails** or the **Narrow Escalation Boundary**, tell the user that it has no effect, and do not write it.",
    "",
    ...(hasRemote
      ? sendThroughGit(folder, prefix, batchCode(batch))
      : [`The instruction files are local files without a Git remote. Edit them directly in \`${folder}\`. Do not ask about a PR and do not commit.`]),
    "",
  ];
}
