#!/usr/bin/env node
/**
 * spec-relay — the CLI of plugin spec-relay: runs the steps of a spec-kit spec in their own Claude Code
 * sessions, in Rex tabs (flow: SPEC-WORKFLOW.md of the plugin). Skills call it as
 * `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" <command>`. Settings: `.specify/spec-relay.json` (lib/config.mjs).
 * Every command prints one JSON line on stdout; progress goes to stderr. Outside Rex nothing opens a tab: the
 * calling session runs the step in place (INLINE).
 *
 *   spec-relay start <NNN> <short-name> [--prompt "<first command>"] [--prefix <p>] [--no-rex] [--no-setup]
 *     worktree mode: creates (or reuses) branch `<prefix>/NNN-short-name` and its worktree `<main>-wt-<prefix>-NNN-…`
 *     from origin/<main>, runs the `setup` commands there, and in Rex opens a tab `spec-NNN-short-name` running
 *     `claude ["<first command>"]` (an open tab of that name is reused). inplace mode: INLINE.
 *     Prints {FEATURE_NUM, BRANCH_NAME, WORKTREE, REX_TAB[, INLINE]}.
 *
 *   spec-relay implement [NNN] [--opus|--fable|--haiku|--model <m>] [--prompt "<note>"] [--here] [--compact] [--new-tab]
 *     Hands /speckit-implement to its own session. An `impl-NNN*` tab running Claude in this checkout at an empty
 *     prompt is reused: `/clear`, then `/speckit-implement <note>` (--compact: `/compact` with the command queued
 *     behind it). A tab at work, with text typed or with no prompt yet gets nothing (SENT false, REASON). No such tab, --new-tab or a
 *     model flag (an open tab keeps its model) ⇒ a new background tab `impl-NNN` running
 *     `claude --model <models.implement> "/speckit-implement <note>"`. worktree mode: must run in the spec's worktree.
 *     Prints {FEATURE_NUM, MODEL (null for a reused tab), REX_TAB, REUSED, SENT, REASON, INLINE}.
 *
 *   spec-relay converge [NNN] [--sonnet|--fable|--haiku|--model <m>] [--prompt "<note>"] [--here] [--plan] [--new-tab]
 *     Hands /speckit-converge to the spec's tab `converge-NNN` (reused after /clear at an empty prompt; at work, text
 *     typed or no prompt yet ⇒ nothing sent, SENT false + REASON), else a new background tab running
 *     `claude --model <models.converge>` where the
 *     code is: inplace ⇒ the repo root; worktree ⇒ the spec's unmerged worktree (`feat/` first), once merged the
 *     docs worktree `docs/NNN-close` from origin (close "pr", created when missing) or the main checkout. The spec is
 *     pinned by SPECIFY_FEATURE_DIRECTORY. --plan only prints. Prints {FEATURE_NUM, FEATURE_DIR, TARGET,
 *     CREATE_WORKTREE, MODEL, IN_REX, DELEGATED, WARNINGS, IMPL_BUSY, REX_TAB, REUSED, SENT, REASON, INLINE};
 *     IMPL_BUSY lists the `impl-NNN*` tabs still at work (converge now would assess half-done code; always empty in
 *     the delegated session, the caller already settled it).
 *
 *   spec-relay close [NNN]
 *     worktree mode, called from a spec worktree: opens tab `close-NNN` in the main checkout running
 *     `claude "/spec-relay:spec-close NNN"` (one still running Claude is not duplicated). Otherwise INLINE.
 *     Prints {FEATURE_NUM, MAIN, REX_TAB, OPENED[, INLINE]}.
 *
 *   spec-relay cleanup <NNN> [--dry-run]
 *     worktree mode, after the PRs are merged: removes the clean worktrees of `*\/NNN-*` branches with a merged PR,
 *     deletes those branches locally and on origin, closes their `spec-NNN-*` tabs and, when no worktree of the spec
 *     was kept, its `impl-` / `converge-` / `close-NNN*` tabs. inplace mode: closes the session tabs that sit idle or
 *     where Claude has exited. Prints {FEATURE_NUM, CLEANED, CLOSED_TABS, …}.
 *
 *   spec-relay status
 *     Settings and where this checkout stands: {CONFIG, MAIN, HERE, BRANCH, FEATURE_NUM, IN_REX, GH}.
 *
 * NNN defaults to the current branch `<prefix>/NNN-…`, else `.specify/feature.json`.
 */
import { cleanup, close, converge, implement, start, status } from "../lib/commands.mjs";

const commands = { start, implement, converge, close, cleanup, status };
const [command, ...args] = process.argv.slice(2);
const fn = command ? commands[command] : undefined;
if (!fn) {
  process.stderr.write(
    `usage: spec-relay ${Object.keys(commands).join(" | ")} (see the header of bin/spec-relay.mjs)\n`,
  );
  process.exitCode = 1;
} else {
  try {
    fn(args);
  } catch (error) {
    process.stderr.write(`spec-relay ${command}: ${String(error.message).split("\n")[0]}\n`);
    process.exitCode = 1;
  }
}
