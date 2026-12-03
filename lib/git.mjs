/** Git and GitHub (`gh`) helpers of the spec workflow. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function tryRun(cmd, args, cwd) {
  try {
    return run(cmd, args, cwd);
  } catch {
    return null;
  }
}

export const log = (message) => process.stderr.write(`${message}\n`);

/** `git worktree list --porcelain` ⇒ [{ path, branch }] (branch null when detached). */
export function parseWorktrees(porcelain) {
  return porcelain
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const lines = block.split("\n");
      const wt = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length) ?? "";
      const branch = lines.find((l) => l.startsWith("branch "))?.slice("branch refs/heads/".length) ?? null;
      return { path: wt, branch };
    });
}

export const worktrees = (cwd) => parseWorktrees(run("git", ["worktree", "list", "--porcelain"], cwd));

/** The first worktree is the main checkout. */
export function mainRoot(cwd) {
  const first = worktrees(cwd)[0];
  if (!first) throw new Error("not inside a git repository");
  return first.path;
}

export const toplevel = (cwd) => run("git", ["rev-parse", "--show-toplevel"], cwd);
export const currentBranch = (cwd) => tryRun("git", ["branch", "--show-current"], cwd) ?? "";

/** `feat/015-x`, `docs/015-close`, `015-x` (old style) belong to spec 015; `main` and other numbers do not. */
export function isSpecBranch(branch, num) {
  return new RegExp(`^(?:[a-z]+/)?${num}-[a-z0-9-]+$`).test(branch);
}

/** Folder of the worktree of `branch`, next to the main checkout: `<root>-wt-<branch with / as ->`. */
export const worktreeDir = (root, branch) => `${root}-wt-${branch.replace(/\//g, "-")}`;

/** Branch and folder of the docs worktree that closes spec NNN (close mode "pr"). */
export function closeWorktree(root, num) {
  const branch = `docs/${num}-close`;
  return { branch, dir: worktreeDir(root, branch) };
}

/** Spec number of the branch `<prefix>/NNN-…`, else of `.specify/feature.json`. */
export function currentSpecNum(dir) {
  const fromBranch = /^(?:[a-z]+\/)?(\d{3})-/.exec(currentBranch(dir))?.[1];
  if (fromBranch) return fromBranch;
  const feature = path.join(dir, ".specify", "feature.json");
  if (!existsSync(feature)) return null;
  const featureDir = JSON.parse(readFileSync(feature, "utf8")).feature_directory ?? "";
  return /(?:^|\/)(\d{3})-/.exec(featureDir)?.[1] ?? null;
}

/** `specs/NNN-…` inside `root`, relative to it; null when the spec is not there. */
export function specDir(root, num) {
  const specs = path.join(root, "specs");
  if (!existsSync(specs)) return null;
  const name = readdirSync(specs).find((entry) => entry.startsWith(`${num}-`));
  return name ? `specs/${name}` : null;
}

/** `specs/NNN-…` as committed at `ref` (e.g. `origin/main` before the main checkout is pulled). */
export function specDirAt(root, ref, num) {
  const names = tryRun("git", ["ls-tree", "--name-only", ref, "specs/"], root) ?? "";
  return names.split("\n").find((name) => name.startsWith(`specs/${num}-`)) ?? null;
}

/** Picks the worktree to work in among the spec's candidates: `feat/` first, then by branch name. */
export function pickSpecWorktree(candidates) {
  const rank = (w) => (w.branch?.startsWith("feat/") ? 0 : 1);
  return [...candidates].sort((x, y) => rank(x) - rank(y) || (x.branch ?? "").localeCompare(y.branch ?? ""))[0] ?? null;
}

/** PR state of `branch`; "unknown" when `gh` fails (offline, not logged in), never mistaken for "no PR". */
export function prState(branch, cwd) {
  const count = (state) =>
    tryRun("gh", ["pr", "list", "--state", state, "--head", branch, "--json", "number", "--jq", "length"], cwd);
  const open = count("open");
  if (open === null) return "unknown";
  if (open !== "0") return "open";
  const merged = count("merged");
  if (merged === null) return "unknown";
  return merged !== "0" ? "merged" : "none";
}

/** Base a new branch starts from: `origin/<main>` after a fetch, else the local main branch (no remote). */
export function startPoint(root, mainBranch) {
  if (tryRun("git", ["remote", "get-url", "origin"], root) === null) return mainBranch;
  run("git", ["fetch", "origin", mainBranch], root);
  return `origin/${mainBranch}`;
}

/** Adds the worktree of `branch` at `dir` (new branch from `base`, or the existing one), never tracking main. */
export function addWorktree(root, branch, dir, base) {
  if (existsSync(dir)) throw new Error(`${dir} exists but is not the worktree of ${branch}`);
  const exists = tryRun("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], root) !== null;
  run("git", ["worktree", "add", ...(exists ? [dir, branch] : ["-b", branch, dir, base])], root);
  // A branch created from origin/main would track it, and a bare `git push` would then target main.
  tryRun("git", ["branch", "--unset-upstream", branch], root);
}
