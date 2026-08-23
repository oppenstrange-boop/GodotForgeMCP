#!/usr/bin/env tsx
import { alwaysOnTools, allTools, progressiveTools } from "../src/tools/catalog.js";
import { TOOL_TOKEN_BUDGET_ACTIVE, TOOL_TOKEN_BUDGET_ALWAYS_ON } from "../src/constants.js";

function estimateTokens(value: unknown): number {
  // CI gate uses a conservative character heuristic until a tokenizer is vendored.
  return Math.ceil(JSON.stringify(value).length / 4);
}

const roleSets: Record<string, string[]> = {
  Architect: ["forge_docs", "forge_inspect", "forge_project_edit", "forge_workflow", "forge_model_profile"],
  SceneBuilder: ["forge_scene_edit", "forge_resource_edit", "forge_validate", "forge_transaction_status"],
  ScriptSmith: ["forge_script_edit", "forge_docs", "forge_validate", "forge_debug"],
  ShaderWright: ["forge_resource_edit", "forge_docs", "forge_validate", "forge_inspect"],
  Playtester: ["forge_runtime_control", "forge_debug", "forge_validate", "forge_inspect"],
  Reviewer: ["forge_validate", "forge_debug", "forge_transaction_status", "forge_inspect"],
  Librarian: ["forge_memory", "forge_inspect", "forge_docs"],
};

const always = estimateTokens(alwaysOnTools);
const all = estimateTokens(allTools);
const roles = Object.fromEntries(Object.entries(roleSets).map(([role, names]) => {
  const active = [...alwaysOnTools, ...progressiveTools.filter((tool) => names.includes(tool.name))];
  return [role, estimateTokens(active)];
}));
const maxRole = Object.entries(roles).sort((a, b) => b[1] - a[1])[0];

console.log(JSON.stringify({
  alwaysOnTools: always,
  alwaysOnBudget: TOOL_TOKEN_BUDGET_ALWAYS_ON,
  allToolsReferenceOnly: all,
  maxRoleScopedActive: { role: maxRole[0], tokens: maxRole[1], budget: TOOL_TOKEN_BUDGET_ACTIVE },
  roleScopedActive: roles,
}, null, 2));

let failed = false;
if (always > TOOL_TOKEN_BUDGET_ALWAYS_ON) {
  console.error(`Always-on tool surface exceeds budget: ${always} > ${TOOL_TOKEN_BUDGET_ALWAYS_ON}`);
  failed = true;
}
if (maxRole[1] > TOOL_TOKEN_BUDGET_ACTIVE) {
  console.error(`Role-scoped active surface exceeds budget: ${maxRole[0]} ${maxRole[1]} > ${TOOL_TOKEN_BUDGET_ACTIVE}`);
  failed = true;
}
if (failed) process.exit(1);
