---
name: spec-converge
description: Before /speckit-converge, warn while the spec's implement tab is still at work, then ask where converge runs — in this session (usually the plan/tasks session), after a /compact, or in its own Rex tab converge-NNN running claude --model opus at the code to assess (spec worktree, or once merged the docs worktree docs/NNN-close). Mandatory hook before /speckit-converge (.specify/extensions.yml); can be called by hand.
user-invocable: true
---

# Spec converge — where converge runs

Converge weighs the code against spec / plan / tasks and appends what is still unbuilt to `tasks.md`, so it runs on
the right code and **before** the work is merged or reported done. Flow: `${CLAUDE_PLUGIN_ROOT}/SPEC-WORKFLOW.md`.
Tool: `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" converge …`. Report to the user in their language.

## When it runs (before `/speckit-converge`)

1. From the `/speckit-converge` arguments take out the spec number `NNN` (if any), `--sonnet` / `--fable` / `--haiku`
   / `--model <m>` (always a new tab), `--here` (run in place), `--tab` (hand to a tab, no question) and `--new-tab`
   (do not reuse the spec's converge tab); the rest is the note.
2. Preview, nothing is changed:

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" converge [NNN] [--model <m>] --plan
   ```

   It prints `{"FEATURE_NUM","FEATURE_DIR","TARGET","CREATE_WORKTREE","MODEL","IN_REX","DELEGATED","WARNINGS","IMPL_BUSY",…}`.
   "spec number unknown" ⇒ ask the user for it.

3. `IMPL_BUSY` not empty (never in the delegated tab: the calling session settled it) ⇒ name the tab and ask with AskUserQuestion: "Wait for it (Recommended)" ⇒ STOP and say to
   call `/speckit-converge` again once that tab is back at an empty prompt; "Converge now anyway" ⇒ go on. Never
   choose for the user.
4. Where to run:
   - `DELEGATED` true (this is the delegated tab) or `IN_REX` false ⇒ here, no question.
   - The user wrote `--here` / `--tab` ⇒ do that, no question.
   - Otherwise AskUserQuestion naming `FEATURE_DIR`, `TARGET` and `MODEL`; put "(Recommended)" by this session's state:
     - "Run in this session": it is at `TARGET` (no `WARNINGS`) and still has room — usually the plan/tasks session.
     - "Compact, then run here": the session is long. Claude cannot type `/compact`: STOP and ask the user to type
       `/compact`, then `/speckit-converge --here`.
     - "Hand to tab converge-NNN (`MODEL`)": this session is not at `TARGET` (`WARNINGS`, e.g. the spec is merged) or
       its context should be kept. `CREATE_WORKTREE` true ⇒ the docs worktree is created first.
5. Run:

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" converge [NNN] [--model <m>] [--here] [--prompt "<note>"]
   ```

   - `REX_TAB` set ⇒ STOP the whole converge run here (do not read tasks, no `after_converge` hooks) and say in 1–2
     lines: `SENT` true ⇒ which tab took it (`REUSED` true: the spec's converge tab got `/clear` and the command;
     otherwise a new tab, with model and `TARGET`); `SENT` false ⇒ tab `<REX_TAB>` did not take it because of
     `REASON` (at work, text typed, or no prompt yet such as the folder trust question): wait for it, or call again
     with `--new-tab`. Never type into that tab yourself.
   - `INLINE` set ⇒ converge here. Prefix converge's scripts with `SPECIFY_FEATURE_DIRECTORY=<FEATURE_DIR>` so the
     right spec is assessed (the delegated tab already has it). `WARNINGS` not empty ⇒ say so in one line first.

## Do not

- Add `--here` / `--tab` on your own, or skip the questions of steps 3 and 4.
- Open another tab outside this command (the delegated session has `SPEC_CONVERGE_DELEGATED`).
- Edit code during converge: new tasks go back through `/speckit-implement`. Never edit or pull the main checkout.
