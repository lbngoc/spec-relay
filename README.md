# spec-relay

Claude Code plugin: run each [spec-kit](https://github.com/github/spec-kit) spec across separate sessions. Plan in
one session, implement in its own Rex tab (reused after `/clear`), converge before the merge, then
close and clean up. Without Rex every step runs in the calling session. The flow: [SPEC-WORKFLOW.md](SPEC-WORKFLOW.md).

## Install

```sh
claude plugin marketplace add lbngoc/spec-relay     # or a local clone: claude plugin marketplace add ~/path/spec-relay
claude plugin install spec-relay@spec-relay
```

Then, in a project that already has spec-kit (`specify init --here --ai claude`):

```
/spec-relay:spec-init            # asks worktree or inplace, writes .specify/spec-relay.json + the hooks
```

Update: `claude plugin marketplace update spec-relay && claude plugin update spec-relay@spec-relay`
(a local-path marketplace is read straight from the folder).

## Contents

| Path                    | What                                                                    |
| ----------------------- | ----------------------------------------------------------------------- |
| `skills/spec-init`      | Sets the flow up in a project                                           |
| `skills/spec-start`     | Hook before `/speckit-specify`: branch + worktree + tab (worktree mode) |
| `skills/spec-implement` | Hook before `/speckit-implement`: tab `impl-NNN`                        |
| `skills/spec-converge`  | Hook before `/speckit-converge`: where converge runs                    |
| `skills/spec-close`     | Closes a spec, cleans up worktrees, branches and tabs                   |
| `bin/spec-relay.mjs`    | The CLI the skills call (parameters in its header comment)              |
| `lib/`                  | Settings, git / gh, Rex tabs                                            |

No dependencies beyond Node.js ≥ 20, `git`, and `gh` / `rex` when used. Tests: `npm test`.
