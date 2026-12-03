// Unit tests of the pure parts (no git, gh or rex): `node --test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, parseConfig } from "../lib/config.mjs";
import { convergeCommand, implementCommand, positional, sessionModel } from "../lib/commands.mjs";
import { closeWorktree, isSpecBranch, parseWorktrees, pickSpecWorktree, worktreeDir } from "../lib/git.mjs";
import { claudeScreenState, isClaudeProcess, isSpecSessionTab } from "../lib/rex.mjs";

test("parseConfig: defaults, merge and validation", () => {
  assert.deepEqual(parseConfig(null), { ...DEFAULTS, models: { ...DEFAULTS.models } });
  const c = parseConfig({ mode: "worktree", close: "pr", setup: ["npm ci"], models: { implement: "haiku" } });
  assert.equal(c.mode, "worktree");
  assert.deepEqual(c.models, { implement: "haiku", converge: "opus" });
  assert.equal(c.branchPrefix, "feat");
  assert.throws(() => parseConfig({ mode: "branch" }), /mode/);
  assert.throws(() => parseConfig({ close: "push" }), /close/);
  assert.throws(() => parseConfig({ setup: "npm ci" }), /setup/);
  assert.throws(() => parseConfig({ models: { converge: "gpt" } }), /models\.converge/);
  assert.throws(() => parseConfig({ branchPrefix: "Feat/" }), /branchPrefix/);
});

test("isSpecBranch: any prefix with the spec number, old style without prefix", () => {
  assert.ok(isSpecBranch("feat/015-tiktok-bestsellers", "015"));
  assert.ok(isSpecBranch("docs/015-close", "015"));
  assert.ok(isSpecBranch("015-old-style", "015"));
  assert.ok(!isSpecBranch("feat/0150-x", "015"));
  assert.ok(!isSpecBranch("feat/014-ops", "015"));
  assert.ok(!isSpecBranch("main", "015"));
  assert.ok(!isSpecBranch("agents/feat/015-x", "015"));
});

test("parseWorktrees: paths and branches, detached has none", () => {
  const porcelain = [
    "worktree /repo\nHEAD abc\nbranch refs/heads/main",
    "worktree /repo-wt-feat-015-x\nHEAD def\nbranch refs/heads/feat/015-x",
    "worktree /tmp/detached\nHEAD 123\ndetached",
  ].join("\n\n");
  assert.deepEqual(parseWorktrees(porcelain), [
    { path: "/repo", branch: "main" },
    { path: "/repo-wt-feat-015-x", branch: "feat/015-x" },
    { path: "/tmp/detached", branch: null },
  ]);
});

test("worktreeDir / closeWorktree: next to the main checkout", () => {
  assert.equal(worktreeDir("/work/v2", "feat/015-x"), "/work/v2-wt-feat-015-x");
  assert.deepEqual(closeWorktree("/work/backend", "016"), {
    branch: "docs/016-close",
    dir: "/work/backend-wt-docs-016-close",
  });
});

test("pickSpecWorktree: feat/ first", () => {
  const picked = pickSpecWorktree([
    { path: "/wt-fix", branch: "fix/016-b" },
    { path: "/wt-feat", branch: "feat/016-a" },
  ]);
  assert.equal(picked.path, "/wt-feat");
  assert.equal(pickSpecWorktree([]), null);
});

test("sessionModel: default, flag, --model, unknown", () => {
  assert.deepEqual(sessionModel([], "sonnet"), { model: "sonnet", asked: false });
  assert.deepEqual(sessionModel(["015", "--opus"], "sonnet"), { model: "opus", asked: true });
  assert.deepEqual(sessionModel(["--model", "fable"], "opus"), { model: "fable", asked: true });
  assert.throws(() => sessionModel(["--model", "gpt"], "opus"), /--model/);
});

test("positional: skips flags and their values", () => {
  assert.deepEqual(positional(["--model", "opus", "015", "--prompt", "chỉ US1", "--here"]), ["015"]);
});

test("implementCommand / convergeCommand: delegated env, note as one argument", () => {
  assert.deepEqual(implementCommand("015", "sonnet", "chỉ US1"), [
    "env",
    "SPEC_IMPL_DELEGATED=015",
    "claude",
    "--model",
    "sonnet",
    "/speckit-implement chỉ US1",
  ]);
  assert.equal(implementCommand("015", "opus", null).at(-1), "/speckit-implement");
  assert.deepEqual(convergeCommand("016", "specs/016-x", "opus", null), [
    "env",
    "SPEC_CONVERGE_DELEGATED=016",
    "SPECIFY_FEATURE_DIRECTORY=specs/016-x",
    "claude",
    "--model",
    "opus",
    "/speckit-converge",
  ]);
});

test("isSpecSessionTab: impl / converge / close of the spec, copies included", () => {
  for (const label of ["impl-016", "impl-016-2", "converge-016", "close-016-3"])
    assert.ok(isSpecSessionTab(label, "016"), label);
  for (const label of ["converge-015", "spec-016-x", "converge-0160", "my-converge-016"])
    assert.ok(!isSpecSessionTab(label, "016"), label);
});

test("isClaudeProcess: by command name, not the version binary", () => {
  assert.ok(isClaudeProcess({ argv0: "claude", invoked_path: "/u/.local/bin/claude" }));
  assert.ok(!isClaudeProcess({ argv0: "-fish", invoked_path: "/opt/homebrew/bin/fish" }));
  assert.ok(!isClaudeProcess({ argv0: "node", invoked_path: "/u/.local/share/claude/versions/2.1" }));
  assert.ok(!isClaudeProcess(undefined));
});

test("claudeScreenState", () => {
  const box = (prompt, footer = "  ⏵⏵ auto mode on (shift+tab to cycle)") =>
    ["⏺ done", "─".repeat(40), prompt, "─".repeat(40), "  Sonnet 5.5  ctx 12%", footer].join("\n");
  const vtFooter = "\x1b[2m  ⏵⏵ auto mode on (shift+tab to cycle)\x1b[0m";
  const cases = [
    ["empty prompt", box("❯ "), "idle"],
    ["placeholder", box('❯ Try "fix typecheck errors"'), "idle"],
    ["working", box("❯ ", "  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt"), "busy"],
    ["typed text", box("❯ half a sentence"), "draft"],
    ["trust menu", " ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm", "draft"],
    ["quoted phrase", ['  + if (line.includes("esc to interrupt")) return "busy";', box("❯ ")].join("\n"), "idle"],
    [
      "queued behind /compact",
      [
        "❯ /compact",
        "❯ /speckit-implement",
        "  ⎿  Queued · ctrl+enter to send now",
        "✢ Compacting conversation… (2s)",
        "❯ Press up to edit queued messages",
        "  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt",
      ].join("\n"),
      "busy",
    ],
    ["dim suggestion (VT)", `❯ \x1b[0m\x1b[2mgo ahead and continue\x1b[0m\r\n${vtFooter}`, "idle"],
    ["typed (VT)", `❯ \x1b[0mgo ahead and continue\r\n${vtFooter}`, "draft"],
    ["busy (VT)", `❯ \x1b[0m\r\n\x1b[2m  ⏵⏵ auto mode · esc to interrupt\x1b[0m`, "busy"],
    [
      "spinner above the box",
      ["⏺ Reading tasks.md", "✻ Working… (12s · esc to interrupt)", "", "─".repeat(40), "❯ ", "─".repeat(40)].join(
        "\n",
      ),
      "busy",
    ],
    ["OSC link", `\x1b(B❯ \x1b(B\x1b[0m\x1b]8;;https://example.com\x07\r\n${vtFooter}`, "idle"],
    ["OSC title + dim", `❯ \x1b]0;title\x1b\\\x1b[2mgo on\x1b[0m\r\n${vtFooter}`, "idle"],
    ["charset + text", `❯ \x1b(Bgo on\r\n${vtFooter}`, "draft"],
    ["no prompt", "$ ls\nREADME.md\n$ ", null],
  ];
  for (const [name, screen, expected] of cases) assert.equal(claudeScreenState(screen), expected, name);
});
