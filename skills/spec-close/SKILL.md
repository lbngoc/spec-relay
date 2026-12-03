---
name: spec-close
description: Close a finished spec — worktree mode with close "pr": Status Implemented + a closing section ("Đóng spec": delivered / follow-ups) in a small docs PR from worktree docs/NNN-close, then clean up the spec's worktrees, branches and Rex tabs; in-place or manual close: the project's own closing steps, then close the spec's tabs. Use when the user says "đóng spec NNN", "spec NNN xong rồi, dọn đi".
user-invocable: true
argument-hint: "[NNN]"
---

# Spec close

Flow: `${CLAUDE_PLUGIN_ROOT}/SPEC-WORKFLOW.md`. Tool: `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs"`. NNN empty ⇒
`.specify/feature.json`. Read the settings first: `spec-relay status` (`CONFIG.mode`, `CONFIG.close`). Report to the
user in their language; the closing text in `spec.md` follows the spec's language.

## Step 0: run in the main checkout (worktree mode)

The last step removes the spec's worktrees and closes their tabs, so it runs from the main checkout. Here in another
worktree (`git rev-parse --show-toplevel` differs from the first line of `git worktree list`):

1. Say in 1–2 lines that spec-close removes this worktree and tab at the end, so it runs in a tab `close-NNN` on the
   main checkout; ask with AskUserQuestion: "Open tab close-NNN (Recommended)" / "Not now".
2. Yes ⇒ `spec-relay close NNN` (prints `{"FEATURE_NUM","MAIN","REX_TAB","OPENED"}`), say which tab took it
   (`OPENED` false: it already runs Claude, switch to it) and STOP. Not in Rex ⇒ the command fails with the
   `cd <main> && claude` hint: pass it on and STOP.

## close "pr" (worktree mode)

Conditions (missing ⇒ tell the user, stop):

- Every PR of the branches `*/NNN-*` is **MERGED**, none **OPEN** (`gh pr list --state all --search "head:feat/NNN"`).
- The spec's worktree has no uncommitted changes (the `docs/NNN-close` worktree of converge may: step 1 commits it).

Steps:

1. Docs worktree `<main>-wt-docs-NNN-close` on branch `docs/NNN-close`:
   - Already there (made by converge) ⇒ reuse it and keep the tasks converge added; bring it up to date
     (`git -C <dir> fetch origin <main> && git -C <dir> merge --ff-only origin/<main>`; else `rebase`, conflicts ⇒ ask).
   - Missing ⇒ `git fetch origin <main> && git worktree add <dir> -b docs/NNN-close origin/<main>`, then
     `git -C <dir> branch --unset-upstream`.
2. In `specs/NNN-*/spec.md` of that worktree:
   - `**Status**:` → the project's closed status when its `CLAUDE.md` names one (e.g. `Done (YYYY-MM-DD)`), else
     `Implemented (closed YYYY-MM-DD, see "Closing" at the end)` (in the spec's language).
   - Append a section `## Closing (YYYY-MM-DD)` (spec's language):
     - **Delivered** (merged into main): one line per PR — main work + review fixes; operational results if any.
     - **Not done, follow up after release** (does not block closing): table `Task | Work | When` from the remaining
       `- [ ]` tasks in `tasks.md`, including those converge added (postponed, real-world checks, metrics after N weeks).
     - **Next** (if any): which later spec continues what.
   - Format with the project's formatter if it has one.
3. Commit `docs(<scope>): close spec NNN, follow-ups recorded` (the project's commit language and rules apply),
   push, open a PR with a short body.
4. Merge **only when the user agrees** (`gh pr merge N --merge --match-head-commit <sha>` once checks pass; the
   project may name another merge method).
5. After the merge, from the main checkout: `git pull --ff-only`, then `spec-relay cleanup NNN` (preview with
   `--dry-run`): removes the clean worktrees of merged branches, deletes them locally and on origin, closes the
   spec's tabs (never the one running the command).
6. The project's own extra closing steps (its `CLAUDE.md`), e.g. clearing temporary data.

## close "manual" (in-place mode, or a project that closes its own way)

1. Follow the project's closing rules in its `CLAUDE.md` (status line, moving open tasks, roadmap…).
2. `spec-relay cleanup NNN` (in-place: closes the spec's `impl-NNN*` / `converge-NNN*` tabs that sit idle or exited;
   a tab still at work is listed in `KEPT_TABS` and left to the user).

## Do not

- Edit code while closing — only the spec's docs.
- Remove a worktree with uncommitted changes, or use `--force`.
- Push the main branch directly, or merge without the user's yes.
