---
name: spec-init
description: Set up the spec-relay spec flow in the current project — write .specify/spec-relay.json (worktree or in-place mode), register the speckit hooks in .specify/extensions.yml and point CLAUDE.md to the flow. Use when the user says "cài spec workflow", "set up spec flow", "init spec-relay" in a project that already has spec-kit.
user-invocable: true
argument-hint: "[worktree|inplace]"
---

# Spec init — install the flow in a project

The flow itself is in `${CLAUDE_PLUGIN_ROOT}/SPEC-WORKFLOW.md`; read it first. This skill only writes the project's
side: settings, hooks and one pointer in `CLAUDE.md`. Report to the user in their language.

## Steps

1. **Check the project.** Run `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" status` from the repo root.
   - No `.specify/` ⇒ STOP: spec-kit is not set up; tell the user to run `specify init --here --ai claude` first.
   - `.specify/spec-relay.json` already there ⇒ show it and ask what to change; do not start over.
2. **Choose the mode** (argument, else AskUserQuestion with the recommendation first):
   - `worktree` (recommended when specs are committed and work is merged through pull requests): one branch
     `feat/NNN-short-name` + worktree per spec, the main checkout stays on the main branch, close by docs PR.
   - `inplace` (recommended when `specs/` is not committed, or one checkout must stay the only one, e.g. VM tests):
     every session at the repo root, the user commits; closing follows the project's own rules.
3. **Write `.specify/spec-relay.json`** with only what differs from the defaults (`lib/config.mjs` lists them):
   - worktree: `{"mode":"worktree","close":"pr","setup":[…]}`. `setup` = the shell commands a fresh worktree needs,
     run inside it with `SPEC_RELAY_MAIN` = the main checkout. Read the repo to propose them (lock file ⇒ `npm ci`;
     ignored files the app needs, e.g. `.env` ⇒ `cp "$SPEC_RELAY_MAIN/.env" .env`, or the project's own setup
     script). A fresh worktree has no dependencies yet: a project script that imports packages runs from the main
     checkout (`node "$SPEC_RELAY_MAIN/scripts/setup.js"`, cwd stays the new worktree) or after the install command.
     Ask the user to confirm the list; never copy secrets the user did not name.
   - inplace: `{"mode":"inplace"}`.
   - Other keys only when asked: `mainBranch`, `branchPrefix`, `models.implement`, `models.converge`.
4. **Register the hooks** in `.specify/extensions.yml` (create the file with a top-level `hooks:` map if missing; keep
   every existing entry, add these as the first entry of their key, skip one already there):

   ```yaml
   before_specify: # worktree mode only
     - extension: spec-relay
       command: spec-relay:spec-start
       description: New spec on its own branch + worktree; in Rex a tab spec-NNN-short-name takes over /speckit-specify
       prompt: A worktree was created ⇒ stop this session and tell the user which tab (or folder) continues; INLINE ⇒ go on here
       optional: false
   before_implement:
     - extension: spec-relay
       command: spec-relay:spec-implement
       description: Hand /speckit-implement to the spec's Rex tab impl-NNN (reused after /clear when idle, else a new one)
       prompt: REX_TAB set ⇒ stop this implement run and say which tab took it (or why it did not); INLINE ⇒ implement here
       optional: false
   before_converge:
     - extension: spec-relay
       command: spec-relay:spec-converge
       description: Warn while the implement tab is at work, then ask where converge runs (this session or tab converge-NNN)
       prompt: REX_TAB set ⇒ stop this converge run and say which tab took it; INLINE ⇒ converge here
       optional: false
   ```

5. **Old local copies.** Project skills in `.claude/skills/` named `spec-start`, `spec-implement`, `spec-converge`,
   `spec-close` (or scripts they call) duplicate the plugin: list them and ask before removing; hooks of
   `.specify/extensions.yml` that call them are replaced by the entries above.
6. **CLAUDE.md**: add (or replace the old flow text with) one short paragraph in the project's language: specs follow
   plugin `spec-relay` (mode, the hooks above), the flow is in its `SPEC-WORKFLOW.md`, settings in
   `.specify/spec-relay.json`. Do not copy the flow itself.
7. Report what was written, and what is not done (nothing committed).

## Do not

- Commit, push, or create a worktree in this skill.
- Change project rules beyond the flow (numbering, closing contents and review rules stay the project's).
