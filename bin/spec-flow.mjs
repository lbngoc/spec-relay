#!/usr/bin/env node
/**
 * spec-flow — the CLI of plugin rex-spec-workflow: hands the steps of a spec to their own Claude Code sessions in Rex
 * tabs (flow: SPEC-WORKFLOW.md of the plugin). Skills call it as `node "${CLAUDE_PLUGIN_ROOT}/bin/spec-flow.mjs"`.
 * Prototype: in-place mode only (every session at the repo root, no worktree).
 *
 *   spec-flow implement [NNN] [--opus|--fable|--haiku|--model <m>] [--prompt "<note>"]
 *                                                  [--here] [--compact] [--new-tab]
 *     Hands /speckit-implement to its own session so the plan/tasks session keeps its decisions and model. An open
 *     `impl-NNN*` tab running Claude in this repo at an empty prompt is reused: `/clear`, then
 *     `/speckit-implement <note>` (--compact: `/compact` with the command queued behind it). A tab at work or with
 *     text typed gets nothing (SENT false, REASON). No such tab, --new-tab or a model flag (an open tab keeps its
 *     model) ⇒ a new background tab `impl-NNN` (taken ⇒ `impl-NNN-2`…) running
 *     `claude --model sonnet "/speckit-implement <note>"`. Prints JSON {FEATURE_NUM, MODEL (null for a reused tab),
 *     REX_TAB, REUSED, SENT, REASON, INLINE}: REX_TAB set ⇒ the calling session stops; INLINE set (not in Rex,
 *     --here, or already inside the delegated session, env SPEC_IMPL_DELEGATED) ⇒ implement in place.
 *
 *   spec-flow converge [NNN] [--sonnet|--fable|--haiku|--model <m>] [--prompt "<note>"]
 *                                                 [--here] [--plan]
 *     Hands /speckit-converge to a background tab `converge-NNN` running `claude --model opus`, the spec pinned by
 *     SPECIFY_FEATURE_DIRECTORY, the session marked SPEC_CONVERGE_DELEGATED=NNN. --plan only prints. Prints JSON
 *     {FEATURE_NUM, FEATURE_DIR, MODEL, IN_REX, DELEGATED, IMPL_BUSY, REX_TAB, INLINE}: IMPL_BUSY lists the
 *     `impl-NNN*` tabs still at work (converge now would assess half-done code); REX_TAB set ⇒ the calling session
 *     stops; INLINE set (--here, not in Rex, or inside the delegated session) ⇒ converge in place.
 *
 *   spec-flow close-tabs [NNN] [--dry-run]
 *     When the spec is closed: closes its `impl-NNN*` / `converge-NNN*` tabs, except the tab running this command
 *     and tabs still at work or with text typed. Prints JSON {FEATURE_NUM, CLOSED, KEPT}.
 *
 * NNN defaults to `.specify/feature.json` (converge: SPEC_CONVERGE_DELEGATED first).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  busyClaudeTabs,
  claudeTabs,
  closeRexTabs,
  handToClaudeTab,
  isSpecSessionTab,
  openRexTab,
  rexSession,
} from "../lib/rex.mjs";

const IMPL_ENV = "SPEC_IMPL_DELEGATED";
const CONVERGE_ENV = "SPEC_CONVERGE_DELEGATED";
const MODELS = ["sonnet", "opus", "fable", "haiku"];
const VALUED = ["--prompt", "--model"];

const [command, ...args] = process.argv.slice(2);
const has = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
const log = (message) => process.stderr.write(`${message}\n`);
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

function sessionModel(fallback) {
  const flag = MODELS.find((m) => has(`--${m}`));
  const model = option("--model") ?? flag ?? fallback;
  if (!MODELS.includes(model)) throw new Error(`--model must be one of ${MODELS.join(", ")}`);
  return { model, asked: has("--model") || flag !== undefined };
}

function specNum(fallback = null) {
  const explicit = args.find((a, i) => /^\d{3}$/.test(a) && !VALUED.includes(args[i - 1]));
  if (explicit) return explicit;
  if (fallback) return fallback;
  const feature = path.join(root, ".specify", "feature.json");
  if (!existsSync(feature)) return null;
  const dir = JSON.parse(readFileSync(feature, "utf8")).feature_directory ?? "";
  return /(?:^|\/)(\d{3})-/.exec(dir)?.[1] ?? null;
}

function requireNum(num) {
  if (!num) throw new Error("spec number unknown: pass NNN");
  return num;
}

function implement() {
  const { model, asked } = sessionModel("sonnet");
  const note = option("--prompt");
  const num = specNum();
  const out = (extra) => console.log(JSON.stringify({ FEATURE_NUM: num, MODEL: model, REX_TAB: null, ...extra }));
  if (process.env[IMPL_ENV]) return out({ INLINE: "already in the delegated implement session" });
  if (has("--here")) return out({ INLINE: "--here" });
  if (!rexSession()) return out({ INLINE: "not in Rex" });
  requireNum(num);
  const message = `/speckit-implement${note ? ` ${note}` : ""}`;
  const handed = handToClaudeTab({
    label: `impl-${num}`,
    dir: root,
    message,
    command: ["env", `${IMPL_ENV}=${num}`, "claude", "--model", model, message],
    compact: has("--compact"),
    fresh: has("--new-tab") || asked,
  });
  if (!handed) return out({ INLINE: "the Rex tab could not be opened" });
  log(
    !handed.SENT
      ? `• ${handed.REASON}; nothing sent (--new-tab opens another session)`
      : handed.REUSED
        ? `✓ Rex tab "${handed.REX_TAB}": ${has("--compact") ? "/compact, /speckit-implement queued behind it" : "/clear, then /speckit-implement"}`
        : `✓ Rex tab "${handed.REX_TAB}" runs /speckit-implement (model ${model}) in ${root}`,
  );
  // A reused tab keeps its own model, which this command does not know.
  out({ ...handed, ...(handed.REUSED ? { MODEL: null } : {}) });
}

function converge() {
  const { model } = sessionModel("opus");
  const note = option("--prompt");
  const delegated = process.env[CONVERGE_ENV] ?? null;
  const num = requireNum(specNum(delegated));
  const inRex = rexSession() !== null;
  const here = delegated !== null || has("--here") || !inRex;
  // The pinned spec folder belongs to the delegated spec only, not to another NNN asked for in that tab.
  const pinned = delegated === num ? (process.env.SPECIFY_FEATURE_DIRECTORY ?? null) : null;
  const specs = path.join(root, "specs");
  const name = existsSync(specs) ? readdirSync(specs).find((e) => e.startsWith(`${num}-`)) : null;
  const featureDir = pinned ?? (name ? `specs/${name}` : null);
  const implBusy = inRex ? busyClaudeTabs(`impl-${num}`, root) : [];
  const out = (extra) =>
    console.log(
      JSON.stringify({
        FEATURE_NUM: num,
        FEATURE_DIR: featureDir,
        MODEL: model,
        IN_REX: inRex,
        DELEGATED: delegated !== null,
        IMPL_BUSY: implBusy,
        REX_TAB: null,
        ...extra,
      }),
    );
  if (has("--plan")) return out({});
  if (implBusy.length > 0) log(`• ${implBusy.join(", ")} still at work: converge now would assess half-done code`);
  if (!featureDir) throw new Error(`no specs/${num}-* in ${root}`);
  if (here) {
    const why = delegated !== null ? "already in the delegated converge session" : inRex ? "--here" : "not in Rex";
    return out({ INLINE: why });
  }
  const tab = openRexTab(
    `converge-${num}`,
    root,
    [
      "env",
      `${CONVERGE_ENV}=${num}`,
      `SPECIFY_FEATURE_DIRECTORY=${featureDir}`,
      "claude",
      "--model",
      model,
      `/speckit-converge${note ? ` ${note}` : ""}`,
    ],
    { unique: true, focus: false },
  );
  if (!tab) throw new Error("the Rex tab could not be opened: rerun with --here to converge in place");
  log(`✓ Rex tab "${tab}" runs /speckit-converge (model ${model}) in ${root}`);
  out({ REX_TAB: tab });
}

function closeTabs() {
  const num = requireNum(specNum());
  // A session at work or with text typed is the owner's to end; sessions at an empty prompt or exited are closed.
  const kept = ["impl", "converge"]
    .flatMap((kind) => claudeTabs(`${kind}-${num}`))
    .filter((tab) => tab.block !== process.env.REX_BLOCK && tab.state !== "idle")
    .map((tab) => tab.label);
  const closed = closeRexTabs((label) => isSpecSessionTab(label, num) && !kept.includes(label), {
    dryRun: has("--dry-run"),
  });
  console.log(JSON.stringify({ FEATURE_NUM: num, CLOSED: closed, KEPT: kept }));
}

const commands = { implement, converge, "close-tabs": closeTabs };
try {
  if (!commands[command])
    throw new Error("usage: spec-tabs.mjs implement | converge | close-tabs (see the header comment)");
  commands[command]();
} catch (error) {
  log(`✗ ${error.message.split("\n")[0]}`);
  process.exitCode = 1;
}
