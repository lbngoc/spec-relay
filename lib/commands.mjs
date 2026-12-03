/**
 * Commands of the `spec-relay` CLI (parameters in bin/spec-relay.mjs). Each prints one JSON line on stdout for the
 * calling skill; progress goes to stderr.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { MODELS, loadConfig } from "./config.mjs";
import {
  addWorktree,
  closeWorktree,
  currentBranch,
  currentSpecNum,
  isSpecBranch,
  log,
  mainRoot,
  pickSpecWorktree,
  prState,
  run,
  specDir,
  specDirAt,
  startPoint,
  toplevel,
  tryRun,
  worktreeDir,
  worktrees,
} from "./git.mjs";
import {
  busyClaudeTabs,
  claudeTabs,
  closeRexTabs,
  handToClaudeTab,
  isSpecSessionTab,
  openRexTab,
  rexSession,
} from "./rex.mjs";

/** Set in the sessions this CLI opens, so they run their step in place instead of opening another tab. */
export const IMPL_ENV = "SPEC_IMPL_DELEGATED";
export const CONVERGE_ENV = "SPEC_CONVERGE_DELEGATED";
/** Plugin skill the `close-NNN` tab runs. */
export const CLOSE_SKILL = "/spec-relay:spec-close";

const VALUED = ["--prompt", "--model", "--prefix"];

export function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
}

export const positional = (args) => args.filter((a, i) => !a.startsWith("--") && !VALUED.includes(args[i - 1] ?? ""));

/** `--sonnet` / `--opus` / `--fable` / `--haiku` / `--model <m>`, else `fallback`; `asked` tells a flag was given. */
export function sessionModel(args, fallback) {
  const flag = MODELS.find((m) => args.includes(`--${m}`));
  const model = option(args, "--model") ?? flag ?? fallback;
  if (!MODELS.includes(model)) throw new Error(`--model must be one of ${MODELS.join(", ")}`);
  return { model, asked: args.includes("--model") || flag !== undefined };
}

/** Command a delegated tab runs: `env <VAR>=NNN [more env] claude --model <m> "<slash command> [note]"`. */
export function sessionCommand({ envVar, num, extraEnv = [], model, slash, note }) {
  return ["env", `${envVar}=${num}`, ...extraEnv, "claude", "--model", model, `${slash}${note ? ` ${note}` : ""}`];
}

export const implementCommand = (num, model, note) =>
  sessionCommand({ envVar: IMPL_ENV, num, model, slash: "/speckit-implement", note });

export const convergeCommand = (num, featureDir, model, note) =>
  sessionCommand({
    envVar: CONVERGE_ENV,
    num,
    extraEnv: [`SPECIFY_FEATURE_DIRECTORY=${featureDir}`],
    model,
    slash: "/speckit-converge",
    note,
  });

const out = (obj) => console.log(JSON.stringify(obj));

function requireNum(num) {
  if (!num || !/^\d{3}$/.test(num)) throw new Error("spec number unknown: pass NNN");
  return num;
}

/** Runs the project's `setup` commands in a new worktree (progress on stderr). */
function setupWorktree(config, root, dir) {
  for (const command of config.setup) {
    log(`… ${command}`);
    execFileSync("sh", ["-c", command], {
      cwd: dir,
      env: { ...process.env, SPEC_RELAY_MAIN: root, SPEC_RELAY_WORKTREE: dir },
      stdio: ["ignore", process.stderr, process.stderr],
    });
  }
}

/** Creates (or finds) the worktree of `branch`; returns { dir, created }. */
function ensureWorktree(config, root, branch, { setup = true } = {}) {
  const open = worktrees(root).find((w) => w.branch === branch);
  if (open) return { dir: open.path, created: false };
  const dir = worktreeDir(root, branch);
  addWorktree(root, branch, dir, startPoint(root, config.mainBranch));
  log(`✓ created worktree ${dir} on ${branch}`);
  if (setup) setupWorktree(config, root, dir);
  return { dir, created: true };
}

/** `start NNN short-name`: branch + worktree of a new spec, and a Rex tab `spec-NNN-short-name` running claude there. */
export function start(args) {
  const [num, name] = positional(args);
  if (!num || !/^\d{3}$/.test(num)) throw new Error("NNN must be 3 digits");
  if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    throw new Error("short-name: lowercase ascii words joined by '-'");
  const root = mainRoot();
  const config = loadConfig(root);
  if (config.mode === "inplace")
    return out({ FEATURE_NUM: num, BRANCH_NAME: null, WORKTREE: null, REX_TAB: null, INLINE: "inplace mode" });
  const branch = `${option(args, "--prefix") ?? config.branchPrefix}/${num}-${name}`;
  const { dir, created } = ensureWorktree(config, root, branch, { setup: !args.includes("--no-setup") });
  if (!created) log(`• worktree for ${branch} already exists: ${dir}`);
  const prompt = option(args, "--prompt");
  const rexTab = args.includes("--no-rex")
    ? null
    : openRexTab(`spec-${num}-${name}`, dir, ["claude", ...(prompt ? [prompt] : [])]);
  log(rexTab ? `✓ Rex tab "${rexTab}" runs claude in ${dir}` : `→ open a new session: cd ${dir} && claude`);
  out({ FEATURE_NUM: num, BRANCH_NAME: branch, WORKTREE: dir, REX_TAB: rexTab });
}

/** `implement [NNN]`: hands /speckit-implement to the spec's `impl-NNN` tab (reused when idle) or a new one. */
export function implement(args) {
  const dir = toplevel();
  const root = mainRoot();
  const config = loadConfig(root);
  const { model, asked } = sessionModel(args, config.models.implement);
  const note = option(args, "--prompt");
  const num = positional(args)[0] ?? currentSpecNum(dir);
  const done = (extra) => out({ FEATURE_NUM: num ?? null, MODEL: model, REX_TAB: null, ...extra });
  if (process.env[IMPL_ENV]) return done({ INLINE: "already in the delegated implement session" });
  if (args.includes("--here")) return done({ INLINE: "--here" });
  requireNum(num);
  if (config.mode === "worktree") {
    const branch = currentBranch(dir);
    if (path.resolve(dir) === path.resolve(root) || !isSpecBranch(branch, num))
      throw new Error(
        `spec ${num} is implemented in its own worktree on ${config.branchPrefix}/${num}-…, not on "${branch}" in ${dir}`,
      );
  }
  if (!rexSession()) return done({ INLINE: "not in Rex" });
  const message = `/speckit-implement${note ? ` ${note}` : ""}`;
  // Reuse the spec's implement tab: implement needs only tasks.md, the spec and the code, all in the repo, so its
  // context is reset first. A model flag or --new-tab asks for a new session, since an open tab keeps its model.
  const handed = handToClaudeTab({
    label: `impl-${num}`,
    dir,
    message,
    command: implementCommand(num, model, note),
    compact: args.includes("--compact"),
    fresh: args.includes("--new-tab") || asked,
  });
  if (!handed) return done({ INLINE: "the Rex tab could not be opened" });
  log(
    !handed.SENT
      ? `• ${handed.REASON}; nothing sent (--new-tab opens another session)`
      : handed.REUSED
        ? `✓ Rex tab "${handed.REX_TAB}": ${args.includes("--compact") ? "/compact, /speckit-implement queued behind it" : "/clear, then /speckit-implement"}`
        : `✓ Rex tab "${handed.REX_TAB}" runs /speckit-implement (model ${model}) in ${dir}`,
  );
  // A reused tab keeps its own model, which this command does not know.
  done({ ...handed, ...(handed.REUSED ? { MODEL: null } : {}) });
}

/** An unmerged worktree of spec NNN (not the main checkout); null when none. Throws when `gh` cannot tell. */
function unmergedSpecWorktree(root, num) {
  const candidates = [];
  for (const w of worktrees(root)) {
    if (!w.branch || !isSpecBranch(w.branch, num) || path.resolve(w.path) === path.resolve(root)) continue;
    const state = prState(w.branch, root);
    if (state === "unknown")
      throw new Error(
        `gh could not tell whether ${w.branch} is merged (offline or not logged in?): fix gh, or pass --here`,
      );
    if (state !== "merged") candidates.push(w);
  }
  return pickSpecWorktree(candidates)?.path ?? null;
}

/**
 * Where converge assesses the code. inplace: the repo root. worktree: the spec's unmerged worktree, else (merged) the
 * docs worktree `docs/NNN-close` when close is "pr", else the main checkout.
 */
function convergeTarget(config, root, num) {
  if (config.mode === "inplace") return { codeAt: root, unmerged: root, docs: false };
  const unmerged = unmergedSpecWorktree(root, num);
  if (unmerged) return { codeAt: unmerged, unmerged, docs: false };
  if (config.close === "pr") return { codeAt: closeWorktree(root, num).dir, unmerged: null, docs: true };
  return { codeAt: root, unmerged: null, docs: false };
}

/** `converge [NNN]`: hands /speckit-converge to a tab `converge-NNN` at the code to assess, or runs it in place. */
export function converge(args) {
  const dir = toplevel();
  const root = mainRoot();
  const config = loadConfig(root);
  const { model, asked } = sessionModel(args, config.models.converge);
  const note = option(args, "--prompt");
  const delegated = process.env[CONVERGE_ENV] ?? null;
  // The delegated tab may sit on a docs branch whose name says nothing about the spec: it is told by env.
  const num = requireNum(positional(args)[0] ?? delegated ?? currentSpecNum(dir));
  // The pinned spec folder belongs to the delegated spec only, not to another NNN asked for in that tab.
  const pinned = delegated === num ? (process.env.SPECIFY_FEATURE_DIRECTORY ?? null) : null;
  const inRex = rexSession() !== null;
  const here = delegated !== null || args.includes("--here") || !inRex;
  const where = delegated === num ? { codeAt: dir, unmerged: dir, docs: false } : convergeTarget(config, root, num);
  const target = here ? dir : where.codeAt;
  const create = !here && where.docs && !existsSync(where.codeAt);
  const warnings = [];
  if (path.resolve(target) !== path.resolve(where.codeAt))
    warnings.push(
      `converge runs in ${target}, but spec ${num} is best assessed in ${where.codeAt}` +
        (where.docs ? " (the spec-close docs worktree, from origin)" : ""),
    );
  // Implement runs where the unmerged code is; a merged spec has no implement tab to wait for. The delegated tab is
  // not asked again: the calling session already settled it.
  const implBusy = inRex && delegated === null && where.unmerged ? busyClaudeTabs(`impl-${num}`, where.unmerged) : [];
  const done = (featureDir, extra) =>
    out({
      FEATURE_NUM: num,
      FEATURE_DIR: featureDir,
      TARGET: target,
      CREATE_WORKTREE: create,
      MODEL: model,
      IN_REX: inRex,
      DELEGATED: delegated !== null,
      WARNINGS: warnings,
      IMPL_BUSY: implBusy,
      REX_TAB: null,
      ...extra,
    });

  if (args.includes("--plan")) {
    // Changes nothing: a docs worktree still to be created will hold origin/main, so look the spec up there.
    let featureDir = pinned ?? (existsSync(target) ? specDir(target, num) : null);
    if (!featureDir && create) featureDir = specDirAt(root, `origin/${config.mainBranch}`, num);
    return done(featureDir, {});
  }
  if (create) ensureWorktree(config, root, closeWorktree(root, num).branch);
  for (const warning of warnings) log(`• ${warning}`);
  if (implBusy.length > 0) log(`• ${implBusy.join(", ")} still at work: converge now would assess half-done code`);
  const featureDir = pinned ?? specDir(target, num);
  if (!featureDir) throw new Error(`no specs/${num}-* in ${target}`);
  if (here) {
    const why = delegated !== null ? "already in the delegated converge session" : inRex ? "--here" : "not in Rex";
    return done(featureDir, { INLINE: why });
  }
  // Like implement: the spec's converge tab at an empty prompt is reused after /clear; one at work gets nothing, so two
  // sessions never append to tasks.md at once. A model flag or --new-tab asks for a new session.
  const message = `/speckit-converge${note ? ` ${note}` : ""}`;
  const handed = handToClaudeTab({
    label: `converge-${num}`,
    dir: target,
    message,
    command: convergeCommand(num, featureDir, model, note),
    fresh: args.includes("--new-tab") || asked,
  });
  if (!handed) throw new Error("the Rex tab could not be opened: rerun with --here to converge in place");
  log(
    !handed.SENT
      ? `• ${handed.REASON}; nothing sent (--new-tab opens another session)`
      : handed.REUSED
        ? `✓ Rex tab "${handed.REX_TAB}": /clear, then /speckit-converge`
        : `✓ Rex tab "${handed.REX_TAB}" runs /speckit-converge (model ${model}) in ${target}`,
  );
  done(featureDir, { ...handed, ...(handed.REUSED ? { MODEL: null } : {}) });
}

/**
 * `close [NNN]`: worktree mode hands skill spec-close to a tab `close-NNN` in the main checkout (its last step removes
 * the spec's worktrees and closes their tabs, so it must not run inside one of them). inplace mode: runs in place.
 */
export function close(args) {
  const dir = toplevel();
  const root = mainRoot();
  const config = loadConfig(root);
  const num = requireNum(positional(args)[0] ?? currentSpecNum(dir));
  const done = (extra) => out({ FEATURE_NUM: num, MAIN: root, REX_TAB: null, OPENED: false, ...extra });
  if (config.mode === "inplace") return done({ INLINE: "inplace mode" });
  if (path.resolve(dir) === path.resolve(root)) return done({ INLINE: "already in the main checkout" });
  if (!rexSession()) throw new Error(`not in Rex: open a session yourself: cd ${root} && claude`);
  // One closing session per spec: a second one would open and merge the same docs PR in parallel.
  const live = claudeTabs(`close-${num}`)[0];
  if (live) {
    log(`• Rex tab "${live.label}" already runs Claude; switch to it`);
    return done({ REX_TAB: live.label });
  }
  const rexTab = openRexTab(`close-${num}`, root, ["claude", `${CLOSE_SKILL} ${num}`], { unique: true });
  if (!rexTab) throw new Error(`the Rex tab could not be opened: open a session yourself: cd ${root} && claude`);
  log(`✓ Rex tab "${rexTab}" runs ${CLOSE_SKILL} ${num} in ${root}`);
  done({ REX_TAB: rexTab, OPENED: true });
}

/**
 * `cleanup NNN [--dry-run]`: after the spec's PRs are merged (worktree mode), removes the clean worktrees of branches
 * `<prefix>/NNN-*`, deletes them locally and on origin, closes the `spec-NNN-*` tab of each cleaned branch, and the
 * session tabs `impl-` / `converge-` / `close-NNN*` once no worktree of the spec was kept. inplace mode: closes the
 * session tabs that sit idle or where Claude has exited. Never closes the tab running this command.
 */
export function cleanup(args) {
  const root = mainRoot();
  const config = loadConfig(root);
  const num = requireNum(positional(args)[0] ?? currentSpecNum(toplevel()));
  const dry = args.includes("--dry-run");
  if (config.mode === "inplace") {
    // A session at work or with text typed is the owner's to end.
    const kept = ["impl", "converge"]
      .flatMap((kind) => claudeTabs(`${kind}-${num}`))
      .filter((tab) => tab.block !== process.env.REX_BLOCK && tab.state !== "idle")
      .map((tab) => tab.label);
    const closed = closeRexTabs((label) => isSpecSessionTab(label, num) && !kept.includes(label), { dryRun: dry });
    return out({ FEATURE_NUM: num, CLEANED: [], CLOSED_TABS: closed, KEPT_TABS: kept });
  }
  const act = (what, fn) => {
    log(`${dry ? "[dry-run] " : ""}${what}`);
    if (!dry) fn();
  };
  run("git", ["fetch", "--prune", "origin"], root);
  const refs = (prefix) => run("git", ["for-each-ref", "--format=%(refname:short)", prefix], root).split("\n");
  const local = refs("refs/heads").filter((b) => isSpecBranch(b, num));
  const remote = refs("refs/remotes/origin")
    .map((r) => r.replace(/^origin\//, ""))
    .filter((b) => isSpecBranch(b, num));
  const cwd = path.resolve(process.cwd());
  const cleaned = [];
  const specTabs = new Set();
  /** A worktree of the spec stays (open PR, uncommitted changes…): a session may still be at work in it. */
  let keptWorktree = false;
  for (const branch of [...new Set([...local, ...remote])].sort()) {
    // Only a merged PR counts: a fresh branch with no commits is also an ancestor of main.
    const pr = prState(branch, root);
    const wt = worktrees(root).find((w) => w.branch === branch);
    if (pr !== "merged") {
      log(
        `• ${branch}: ${pr === "open" ? "PR still open" : pr === "unknown" ? "gh could not tell" : "no merged PR"}, skipped`,
      );
      if (wt) keptWorktree = true;
      continue;
    }
    if (wt) {
      if (cwd === wt.path || cwd.startsWith(`${wt.path}${path.sep}`)) {
        log(`• ${branch}: this command runs inside its worktree; run it from the main checkout. Skipped`);
        keptWorktree = true;
        continue;
      }
      if (run("git", ["status", "--porcelain"], wt.path) !== "") {
        log(`• ${branch}: worktree ${wt.path} has uncommitted changes, skipped`);
        keptWorktree = true;
        continue;
      }
      act(`remove worktree ${wt.path}`, () => run("git", ["worktree", "remove", wt.path], root));
    }
    if (local.includes(branch)) act(`delete local branch ${branch}`, () => run("git", ["branch", "-D", branch], root));
    if (remote.includes(branch))
      act(`delete origin/${branch}`, () => run("git", ["push", "origin", "--delete", branch], root));
    cleaned.push(branch);
    specTabs.add(`spec-${branch.slice(branch.indexOf("/") + 1)}`);
  }
  // Session tabs go only with a branch cleaned by this run (a rerun never closes a session still at work), and only
  // when no worktree of the spec was kept.
  if (cleaned.length > 0 && keptWorktree)
    log(`• a worktree of spec ${num} was kept: tabs impl-${num}*, converge-${num}*, close-${num}* stay open`);
  const closed =
    cleaned.length > 0
      ? closeRexTabs(
          (label) =>
            specTabs.has(label.replace(/-\d+$/, "")) ||
            specTabs.has(label) ||
            (!keptWorktree && isSpecSessionTab(label, num)),
          { dryRun: dry },
        )
      : [];
  for (const label of closed) log(`${dry ? "[dry-run] " : ""}close Rex tab ${label}`);
  out({ FEATURE_NUM: num, CLEANED: cleaned, CLOSED_TABS: closed, KEPT_WORKTREE: keptWorktree });
}

/** `status`: the project's settings and where this checkout stands, for skills and for the owner. */
export function status() {
  const dir = toplevel();
  const root = mainRoot();
  const config = loadConfig(root);
  out({
    CONFIG: config,
    MAIN: root,
    HERE: dir,
    BRANCH: currentBranch(dir),
    FEATURE_NUM: currentSpecNum(dir),
    IN_REX: rexSession() !== null,
    GH: tryRun("gh", ["auth", "status"], root) !== null,
  });
}
