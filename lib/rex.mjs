/**
 * Rex tabs for the Claude Code sessions of a spec. Outside Rex every function returns null / an empty list and the
 * caller runs in place.
 */
import { execFileSync } from "node:child_process";
import { basename, isAbsolute, relative, resolve } from "node:path";

function tryRex(...args) {
  try {
    return execFileSync("rex", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return null;
  }
}

/** Parses a `rex … --json` reply; null when the command fails or the reply is not JSON. */
function rexJson(...args) {
  const raw = tryRex(...args);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** `{ session_id, window_id, block_id }` of the pane this runs in (by `REX_BLOCK`); null outside Rex. */
const whoami = (env = process.env) => (env.REX_BLOCK ? rexJson("whoami", "--json") : null);

/** Rex session of this terminal, null outside Rex. Rex sets `REX_BLOCK` per pane, not `REX_SESSION` (fallback only). */
export function rexSession(env = process.env) {
  return whoami(env)?.session_id || env.REX_SESSION || null;
}

export function rexWindows(session) {
  const reply = rexJson("window", "ls", "-s", session, "--json");
  return reply === null ? null : (reply.windows ?? []);
}

/** Opens tab `label` running `command` in `dir`; an open tab of that name is reused unless `unique` (`label-2`…). */
export function openRexTab(label, dir, command, { unique = false, focus = true } = {}) {
  const session = rexSession();
  if (!session) return null;
  const windows = rexWindows(session);
  if (windows === null) return null;
  const labels = new Set(windows.map((w) => w.label));
  if (labels.has(label) && !unique) return label;
  let name = label;
  for (let i = 2; labels.has(name); i++) name = `${label}-${i}`;
  const opened = tryRex(
    "window",
    "new",
    "-s",
    session,
    name,
    "-c",
    dir,
    `--focus=${focus}`,
    "--json",
    "--",
    ...command,
  );
  return opened === null ? null : name;
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
const ESCAPE_BODY = String.raw`\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()#][0-9A-Za-z]|[=>78]`;
const ESCAPES = new RegExp(`\x1b(?:${ESCAPE_BODY})`, "g");
const LEADING_ESCAPE = new RegExp(`^\x1b(?:${ESCAPE_BODY})`);

/** True when the first visible character after `❯` is dim (SGR 2): Claude Code's placeholder, not typed text. */
function dimPromptText(rawLine) {
  const rest = rawLine.slice(rawLine.indexOf("❯") + 1);
  let dim = false;
  for (let i = 0; i < rest.length;) {
    if (rest[i] === "\x1b") {
      const match = LEADING_ESCAPE.exec(rest.slice(i));
      if (!match) return false;
      const sgr = /^.\[([0-9;]*)m$/.exec(match[0]);
      if (sgr) {
        for (const param of sgr[1] === "" ? ["0"] : sgr[1].split(";")) {
          if (param === "0" || param === "22") dim = false;
          if (param === "2") dim = true;
        }
      }
      i += match[0].length;
    } else if (rest[i] === " " || rest[i] === " ") i += 1;
    else return dim;
  }
  return false;
}

/**
 * State of a Claude Code session read off its tab's screen: "busy" (`esc to interrupt` in the footer or the spinner
 * line just above the prompt box), "draft" (text typed or a menu open), "idle" (empty prompt or only the dim
 * placeholder), null when no prompt is on screen. Only "idle" is safe to type into.
 */
export function claudeScreenState(screen) {
  const raw = screen.split(/\r?\n/).slice(-60);
  const lines = raw.map((line) => line.replace(ESCAPES, ""));
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trimStart().startsWith("❯")) {
      at = i;
      break;
    }
  }
  if (at < 0) return null;
  if (lines.slice(at + 1).some((line) => line.includes("esc to interrupt"))) return "busy";
  let above = at - 1;
  if (above >= 0 && /^\s*─/.test(lines[above])) above--;
  while (above >= 0 && lines[above].trim() === "") above--;
  if (above >= 0 && /^\s*[✻✶✳✢✽·*]\s.*esc to interrupt/.test(lines[above])) return "busy";
  const text = lines[at].trimStart().slice(1).trim();
  if (text === "" || dimPromptText(raw[at])) return "idle";
  return /^Try "/.test(text) ? "idle" : "draft";
}

const tabScreen = (block) => claudeScreenState(tryRex("block", "capture", "-b", block, "--format=vt") ?? "");

/** Types `text`, then Enter as a separate write: a longer chunk ending in CR is read by Claude Code as a paste. */
function typeInto(block, text) {
  // A newline inside the text would submit it half-way: Claude Code's prompt gets one line.
  const line = text.replace(/\s*[\r\n]+\s*/g, " ").trim();
  execFileSync("rex", ["block", "send", "-b", block, line], { stdio: "ignore" });
  sleepMs(300);
  execFileSync("rex", ["block", "send", "-b", block, "\r"], { stdio: "ignore" });
}

function waitState(block, state, timeoutMs) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    sleepMs(500);
    if (tabScreen(block) === state) return true;
    if (Date.now() > end) return false;
  }
}

function waitIdle(block, timeoutMs) {
  const end = Date.now() + timeoutMs;
  sleepMs(1000);
  for (;;) {
    const state = tabScreen(block);
    if (state === "idle") return true;
    if (state === "draft" || Date.now() > end) return false;
    sleepMs(2000);
  }
}

export function isClaudeProcess(fg) {
  if (!fg) return false;
  return [fg.argv0, fg.invoked_path].some((name) => name && basename(name) === "claude");
}

/** The pane of the tab whose foreground program is Claude Code, with its cwd; null when Claude has exited. */
function claudePane(windowId) {
  const blocks = rexJson("block", "ls", "-w", windowId, "--json", "--short=false")?.blocks ?? [];
  for (const { block_id } of blocks) {
    const fg = rexJson("block", "call", "-b", block_id, "process")?.foreground;
    if (isClaudeProcess(fg)) return { block: block_id, cwd: fg.cwd ?? null };
  }
  return null;
}

const isWithin = (cwd, dir) => {
  const rel = relative(resolve(dir), resolve(cwd));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Open tabs `label` / `label-k` running Claude Code (in `dir` when given), with their screen state. */
export function claudeTabs(label, dir) {
  const session = rexSession();
  const windows = session ? rexWindows(session) : null;
  const own = new RegExp(`^${label}(-\\d+)?$`);
  const tabs = [];
  for (const w of windows ?? []) {
    if (!w.label || !own.test(w.label)) continue;
    const pane = claudePane(w.window_id);
    if (!pane || (dir && pane.cwd && !isWithin(pane.cwd, dir))) continue;
    tabs.push({ label: w.label, block: pane.block, state: tabScreen(pane.block) });
  }
  return tabs;
}

/** Labels of the `label*` tabs still at work in `dir` (the tab running this command left out). */
export function busyClaudeTabs(label, dir) {
  return claudeTabs(label, dir)
    .filter((tab) => tab.block !== process.env.REX_BLOCK && tab.state === "busy")
    .map((tab) => tab.label);
}

/**
 * Hands `message` (a slash command) to the Claude session of tab `label` in `dir`: a tab at an empty prompt is reused
 * (`/clear`, then `message`; `compact`: `/compact` with `message` queued behind it); a tab at work, with text typed,
 * or with no prompt on screen yet (starting, a dialog) gets nothing (`SENT` false, `REASON`) and no second tab is
 * opened beside it; no tab (or `fresh`) ⇒ a new background tab running `command`.
 * Returns `{ REX_TAB, REUSED, SENT, REASON? }`, or null outside Rex / when the tab could not be opened.
 */
const OCCUPIED_REASON = {
  busy: "is still working",
  draft: "has text typed or a menu open",
  none: "shows no prompt yet (starting, or a dialog such as the folder trust question)",
};

export function handToClaudeTab({ label, dir, message, command, compact = false, fresh = false }) {
  if (!rexSession()) return null;
  const tabs = fresh ? [] : claudeTabs(label, dir);
  const idle = tabs.find((tab) => tab.state === "idle");
  if (idle) {
    const reused = { REX_TAB: idle.label, REUSED: true };
    if (compact) {
      typeInto(idle.block, "/compact");
      waitState(idle.block, "busy", 5_000);
      typeInto(idle.block, message);
      return { ...reused, SENT: true };
    }
    typeInto(idle.block, "/clear");
    if (!waitIdle(idle.block, 15_000))
      return { ...reused, SENT: false, REASON: "/clear did not return to an empty prompt" };
    typeInto(idle.block, message);
    return { ...reused, SENT: true };
  }
  // Claude runs there but its prompt is not usable: never open a second session beside it.
  const occupied = tabs.filter((tab) => tab.state !== "idle");
  if (occupied.length) {
    return {
      REX_TAB: occupied[0].label,
      REUSED: true,
      SENT: false,
      REASON: occupied.map((tab) => `${tab.label} ${OCCUPIED_REASON[tab.state] ?? OCCUPIED_REASON.none}`).join("; "),
    };
  }
  const opened = openRexTab(label, dir, command, { unique: true, focus: false });
  return opened ? { REX_TAB: opened, REUSED: false, SENT: true } : null;
}

/** Closes the tabs `isTarget(label)` accepts, never the tab running this command. Returns their labels. */
export function closeRexTabs(isTarget, { dryRun = false } = {}) {
  const me = whoami();
  const windows = me?.session_id ? rexWindows(me.session_id) : null;
  const closed = [];
  for (const w of windows ?? []) {
    if (!w.label || !isTarget(w.label) || w.window_id === me.window_id) continue;
    if (!dryRun && tryRex("window", "close", "-s", me.session_id, w.window_id) === null) continue;
    closed.push(w.label);
  }
  return closed;
}

/** Session tabs of spec NNN: `impl-NNN`, `converge-NNN`, `close-NNN` and their `-2`, `-3`… copies. */
export const isSpecSessionTab = (label, num) => new RegExp(`^(impl|converge|close)-${num}(-\\d+)?$`).test(label);
