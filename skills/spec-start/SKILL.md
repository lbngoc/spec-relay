---
name: spec-start
description: Start a new spec on its own branch + worktree (feat/NNN-short-name, <main>-wt-feat-NNN-short-name) from origin/main; inside Rex a tab spec-NNN-short-name takes over /speckit-specify. Mandatory hook before /speckit-specify in worktree mode (.specify/extensions.yml); can be called by hand ("tạo spec mới", "mở worktree cho spec").
user-invocable: true
---

# Spec start — one spec, one branch, one worktree

Flow: `${CLAUDE_PLUGIN_ROOT}/SPEC-WORKFLOW.md`. Tool: `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" start …`
(parameters in its header comment). Report to the user in their language.

## When it runs (before `/speckit-specify`, or by hand)

1. **Already in place?** The current branch is `<prefix>/NNN-…` and this folder is not the main checkout (first line
   of `git worktree list`) ⇒ use that NNN, skip the steps below and let `/speckit-specify` go on (this is the new
   session in the worktree).
2. **NNN**: the project's own numbering rule when its `CLAUDE.md` has one (for example ranges per site); otherwise
   the highest number in `specs/` of `origin/<main>` and in the branches `*/NNN-*` (local and origin), plus 1, three
   digits. **short-name**: 2–4 ascii words joined by `-`, like spec-kit's short name. Pass the same NNN to
   `/speckit-specify` (`--number NNN`).
3. Run:

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" start NNN short-name --prompt "/speckit-specify <the user's description>"
   ```

   It prints `{"FEATURE_NUM","BRANCH_NAME","WORKTREE","REX_TAB"}` (`--prefix <p>` for another branch prefix).

4. `INLINE` set (in-place mode) ⇒ continue `/speckit-specify` here. Otherwise **STOP this session**, write no spec
   here:
   - `REX_TAB` set ⇒ tell the user to switch to that tab: the new session already got `/speckit-specify`.
   - `REX_TAB` null ⇒ tell the user to run `cd WORKTREE && claude`, then `/speckit-specify` again.

## Do not

- Write `specs/NNN-*/` from the main checkout or from another spec's branch, unless the user confirms it.
- Use `claude -w` / EnterWorktree (wrong folder convention).
- Commit or push just because a branch was created.
