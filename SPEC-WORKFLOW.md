# Working on one spec: sessions, tabs and hooks

How a project runs [GitHub spec-kit](https://github.com/github/spec-kit) with plugin `spec-relay`, so that
the steps of one spec are split over separate Claude Code sessions. Plain spec-kit runs every `/speckit-*` command in
the calling session; the plugin's mandatory hooks (`.specify/extensions.yml`, written by `/spec-relay:spec-init`)
hand some steps to another session. Tool: `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-relay.mjs" <command>` (parameters in
its header comment). Settings: `.specify/spec-relay.json` (`lib/config.mjs`).

## Two modes

|               | `worktree`                                                                       | `inplace`                                                         |
| ------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| For           | Specs committed, work merged through pull requests                               | `specs/` not committed, or one checkout must stay the only one    |
| Where         | Branch `feat/NNN-short-name` + worktree `<main>-wt-feat-NNN-short-name` per spec | Every session at the repo root                                    |
| Main checkout | Stays on the main branch (daily work, operations)                                | Is where the spec is worked on                                    |
| Closing       | `close: "pr"`: docs PR from worktree `docs/NNN-close`, then `cleanup`            | `close: "manual"`: the project's own steps, then `cleanup` (tabs) |

The session flow is the same in both modes.

## Needs

| Tool                                      | Used for                                                | Required                                                         |
| ----------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------- |
| `git` (with `git worktree`), Node.js ≥ 20 | The CLI                                                 | Yes                                                              |
| Claude Code, spec-kit (`specify init`)    | The sessions, `/speckit-*`                              | Yes                                                              |
| [`gh`](https://cli.github.com), logged in | Whether a branch is merged (converge, cleanup), PRs     | worktree mode                                                    |
| Rex (`rex`)                               | Opening tabs, typing into a tab, reading a tab's screen | No: without Rex every step runs in place, in the calling session |

## The flow: two sessions for a spec, a short one to close

| Session                                        | Work                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **A**: tab `spec-NNN-short-name`, Opus / Fable | `/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement` (to B) |
| **B**: tab `impl-NNN`, Sonnet                  | Works through `tasks.md`                                                                                                        |
| **A**                                          | `/speckit-converge` → "run in this session". New tasks ⇒ `/speckit-implement` (sent to B again); repeat until converge is clean |
| **A**                                          | Commit / PR, review, fix (many fixes ⇒ write them as tasks, send to B), merge                                                   |
| **C**: tab `close-NNN` on the main checkout    | `/spec-relay:spec-close NNN` (A may hand it over) → docs PR → merge → `cleanup` closes A, B and removes the worktree            |

In `inplace` mode session A is the user's own tab at the repo root, and closing runs in A.

**Converge first, then PR and merge** (or report done and commit). Converge finds what the spec asks for and the code
still lacks; a review only sees the diff. Converge after the merge still works, but only records follow-ups.

**One session edits files at a time.** A and B share a checkout: while B works, A does not edit code or `tasks.md`.
B is done when tab `impl-NNN` is back at an empty prompt (it ends with its own summary); only then go back to A.
Converge called while B is at work reports `IMPL_BUSY`, and Claude asks before going on.

## Step by step

### `/speckit-specify`: skill `spec-start` (hook `before_specify`, worktree mode)

- Creates branch `feat/NNN-short-name` and its worktree from `origin/<main>`, runs the project's `setup` commands
  there (with `SPEC_RELAY_MAIN` = the main checkout: copy `.env`, `npm ci`…).
- In Rex: opens tab `spec-NNN-short-name` running `claude` in the worktree with `/speckit-specify` already sent; the
  calling session stops.
- NNN follows the project's numbering rule when its `CLAUDE.md` has one, else highest + 1.

### `/speckit-implement`: skill `spec-implement` (hook `before_implement`)

- An `impl-NNN*` tab of the spec running Claude in this checkout, at an empty prompt (Claude Code's dim suggestion
  alone still counts as empty) ⇒ **reused**: it gets `/clear` (fresh context, no tokens spent), then
  `/speckit-implement <note>`. A tab at work, with text typed or a menu open ⇒ nothing is sent, the reason is
  reported (wait for it, or `--new-tab`).
- No tab, or Claude in it has exited ⇒ a background tab `impl-NNN` running
  `claude --model sonnet "/speckit-implement <note>"`.
- Parameters: `--compact` (`/compact` instead of `/clear` when the next round needs the previous one; the command is
  queued behind it), `--new-tab`, `--opus` / `--fable` / `--model <m>` (another model, always a new tab since an
  open tab keeps its model), `--here` (run in place).
- Inside tab B, `/speckit-implement` runs in place (the tab carries `SPEC_IMPL_DELEGATED=NNN`, also after `/clear`).

### `/speckit-converge`: skill `spec-converge` (hook `before_converge`)

An `impl-NNN*` tab still at work is reported first (`IMPL_BUSY`). Then it asks where to run (`--here` / `--tab` skip
the question; inside the delegated tab or outside Rex it runs in place):

- **Run in this session**: usually A, which holds the design decisions.
- **Compact, then run here**: A is long; Claude stops, you type `/compact`, then `/speckit-converge --here`.
- **Hand to tab `converge-NNN`** (`claude --model opus`; `--sonnet` / `--fable` / `--model` pick another model):
  - inplace ⇒ the repo root;
  - worktree, spec not merged ⇒ the spec's worktree (`feat/` first);
  - worktree, spec merged ⇒ the docs worktree `docs/NNN-close` (from `origin/<main>`, created when missing): the tasks
    converge adds land in the branch spec-close commits; the main checkout is never edited or pulled.
- The tab pins the spec with `SPECIFY_FEATURE_DIRECTORY`, so a stale `.specify/feature.json` cannot pick the wrong spec.

### Commit, PR, review, merge (session A)

Commit and open the PR the project's way, review, fix. Few small fixes ⇒ A fixes them. Many, or a wide one ⇒ write
them as new tasks in `tasks.md`, then `/speckit-implement` (B does them, A keeps its context for decisions). A large
fix or one that touches the spec's requirements ⇒ converge once more. Merge when the review is clean and checks pass.

### `/spec-relay:spec-close NNN`

- After every PR of the spec is merged (worktree mode); no need to wait for production (post-release checks go to the
  follow-up table).
- Called from the spec's worktree ⇒ asks, then `spec-relay close NNN` opens tab `close-NNN` on the main checkout
  running the skill (a `close-NNN` tab still running Claude is not duplicated); A stops, usually no `/exit` needed.
- close "pr": worktree `docs/NNN-close` (reused if converge made it) → Status `Implemented` + section "Closing"
  (delivered; follow-ups including the converge tasks left) → docs PR → merge when you agree →
  `git pull --ff-only` on the main checkout → `spec-relay cleanup NNN`.
- `cleanup` only cleans branches with a merged PR: removes clean worktrees, deletes the branches locally and on
  origin, closes their `spec-NNN-*` tabs; `impl-NNN*`, `converge-NNN*`, `close-NNN*` are closed when this run cleaned
  a branch and no worktree of the spec was kept. The tab running `cleanup` is never closed. A worktree with
  uncommitted changes (or an open PR) stays, with its tabs.
- close "manual": the project's steps, then `spec-relay cleanup NNN` closes the idle or exited session tabs.

## Hooks and tabs

| Command              | Hook               | Skill            | Tab                          | Default model |
| -------------------- | ------------------ | ---------------- | ---------------------------- | ------------- |
| `/speckit-specify`   | `before_specify`   | `spec-start`     | `spec-NNN-short-name`        | yours         |
| `/speckit-implement` | `before_implement` | `spec-implement` | `impl-NNN` (reused)          | sonnet        |
| `/speckit-converge`  | `before_converge`  | `spec-converge`  | `converge-NNN` (when handed) | opus          |
| `spec-close`         | (by hand)          | `spec-close`     | `close-NNN` (worktree mode)  | yours         |

Projects keep their own extra hooks (reuse scans, DRY reviews, branch checks) next to these in `extensions.yml`.

## When something goes wrong

- **Tab B did not take the command** (`SENT: false`): B is at work or has text typed. Wait, or `--new-tab`.
- **Converge reports `IMPL_BUSY`**: tab `impl-NNN` is still working. Wait until it is back at an empty prompt.
- **Converge reports `gh could not tell`**: `gh` is not logged in or offline; `gh auth status`, or `--here`.
- **Converge picks the wrong spec**: pass the number (`/speckit-converge 016`), or check `SPECIFY_FEATURE_DIRECTORY` /
  `.specify/feature.json` of the checkout it runs in.
- **Where would converge run?** `spec-relay converge NNN --plan` (creates nothing).
- **Cleanup skipped a branch**: PR not merged, `gh` failed, or the worktree has changes; preview with
  `spec-relay cleanup NNN --dry-run`. While a worktree is kept, the spec's session tabs stay too.
- **No tab opens**: `rex whoami --json` must show a `session_id`; outside Rex add `--here` or open the session yourself.
- **A new tab waits at "Do you trust this folder?"**: Claude Code asks once per new folder (a new worktree is one).
  Answer it in that tab; the queued command then runs.
