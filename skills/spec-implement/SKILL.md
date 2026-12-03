---
name: spec-implement
description: Hand /speckit-implement to its own session — inside Rex, reuse the spec's tab impl-NNN when it sits at an empty prompt (/clear first), else open a background tab impl-NNN in this checkout running claude --model sonnet (default), so the plan/tasks session keeps its decisions and model. Mandatory hook before /speckit-implement (.specify/extensions.yml); can be called by hand.
user-invocable: true
---

# Spec implement — implement runs in its own session

The specify / plan / tasks / analyze / converge session keeps the design decisions and the session's model (usually
Opus or Fable). Implement goes to its own session, Sonnet by default: the spec's `impl-NNN` tab when it is open at an
empty prompt (reused, context reset with `/clear`), else a new tab. The whole flow is in
`${CLAUDE_PLUGIN_ROOT}/SPEC-WORKFLOW.md`. Tool: `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" implement` (parameters in its header comment).

## When it runs (before `/speckit-implement`)

1. From the `/speckit-implement` arguments take out `--opus` / `--fable` / `--haiku` / `--model <m>` (model; always a
   new tab, since an open tab keeps its model), `--here` (run in place), `--compact` (the reused tab gets `/compact`
   instead of `/clear`, when the next round needs the previous one) and `--new-tab` (do not reuse); the rest is the
   note.
2. Run:

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" implement [--opus|--fable|--model <m>] [--here] [--compact] [--new-tab] [--prompt "<note>"]
   ```

   It prints `{"FEATURE_NUM","MODEL","REX_TAB","REUSED","SENT","REASON","INLINE"}`. An error "own worktree" (worktree
   mode, not in the spec's worktree) ⇒ STOP and ask: open the spec's worktree (`spec-relay start NNN short-name`), or
   rerun with `--here`.

3. `REX_TAB` set ⇒ STOP the whole implement run in this session (do not read tasks, do not edit code, do not run
   `after_implement` hooks), so only one session edits the codebase. Tell the user in their language, 1–2 lines:
   - `SENT` true, `REUSED` false: handed to the new tab `<REX_TAB>` (model `<MODEL>`).
   - `SENT` true, `REUSED` true: tab `<REX_TAB>` got `/clear` (or `/compact`, the command queued behind it) and
     `/speckit-implement` (`MODEL` null: the tab keeps its model).
   - `SENT` false: tab `<REX_TAB>` did not take it because of `REASON` (at work, text typed or a menu open). Propose
     waiting for it, or calling again with `--new-tab`. Never type into that tab yourself.
4. `INLINE` set (already the delegated session, `--here`, or not in Rex) ⇒ implement here as usual.

## Do not

- Add `--here` on your own.
- Open another tab outside this command (the delegated session has `SPEC_IMPL_DELEGATED`, so the command answers
  `INLINE` there).
- Edit code or `tasks.md` in the calling session while the implement tab is at work.
