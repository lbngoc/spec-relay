/**
 * Project settings of the spec workflow: `.specify/spec-relay.json` at the main checkout (written by skill spec-init).
 * Only what really differs between projects lives there; everything else is the plugin's convention.
 *
 *   {
 *     "mode": "worktree" | "inplace",     // worktree: one branch + worktree per spec; inplace: every session at the repo root
 *     "mainBranch": "main",                // branch specs start from and merge into
 *     "branchPrefix": "feat",              // spec branch `<prefix>/NNN-short-name`
 *     "setup": ["npm ci"],                 // shell commands run in a new worktree (env SPEC_RELAY_MAIN, SPEC_RELAY_WORKTREE)
 *     "close": "pr" | "manual",            // pr: docs PR from worktree docs/NNN-close; manual: the project's own steps
 *     "models": { "implement": "sonnet", "converge": "opus" }
 *   }
 *
 * No file ⇒ `inplace` with the defaults below (nothing is created behind the owner's back).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const CONFIG_FILE = ".specify/spec-relay.json";
export const MODELS = ["sonnet", "opus", "fable", "haiku"];

export const DEFAULTS = Object.freeze({
  mode: "inplace",
  mainBranch: "main",
  branchPrefix: "feat",
  setup: [],
  close: "manual",
  models: { implement: "sonnet", converge: "opus" },
});

/** Settings merged over the defaults; throws on a value the plugin does not know. */
export function parseConfig(raw) {
  const given = raw ?? {};
  const config = {
    ...DEFAULTS,
    ...given,
    models: { ...DEFAULTS.models, ...(given.models ?? {}) },
  };
  if (!["worktree", "inplace"].includes(config.mode))
    throw new Error(`${CONFIG_FILE}: mode must be "worktree" or "inplace"`);
  if (!["pr", "manual"].includes(config.close)) throw new Error(`${CONFIG_FILE}: close must be "pr" or "manual"`);
  if (!/^[a-z]+$/.test(config.branchPrefix)) throw new Error(`${CONFIG_FILE}: branchPrefix must be lowercase letters`);
  if (!Array.isArray(config.setup) || config.setup.some((c) => typeof c !== "string"))
    throw new Error(`${CONFIG_FILE}: setup must be a list of shell commands`);
  for (const [step, model] of Object.entries(config.models))
    if (!MODELS.includes(model)) throw new Error(`${CONFIG_FILE}: models.${step} must be one of ${MODELS.join(", ")}`);
  return config;
}

/** Settings of the repository whose main checkout is `root`. */
export function loadConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  if (!existsSync(file)) return parseConfig(null);
  return parseConfig(JSON.parse(readFileSync(file, "utf8")));
}
