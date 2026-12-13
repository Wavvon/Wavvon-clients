// Props of shared components that only one app supplies.
//
// packages/ui components are prop-only: a platform-bound feature arrives as an
// optional prop an app may omit. That is the sharing model working — and it is
// also how a feature goes missing on one client without anything failing.
//
// The check is per component: for each optional member of a shared component's
// Props, it reads the attributes each app writes where it renders that
// component. Members of action and option objects (`*Actions`, `*Options`,
// `*Params`, and Props an app builds as an object) are matched by name. A
// callback passed as an empty arrow counts as missing, required or not.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Props that are platform-bound on purpose: the capability exists on one side
// only, so the shared component hiding its control is the design working.
const PLATFORM_BOUND = new Map([
  ["onClearLocalData", "wipes the desktop shell's local store (Tauri clear_local_data); a browser keeps no such store"],
  ["onOpenOsPipWindow", "OS picture-in-picture window; a browser has no equivalent"],
  ["onCloseOsPipWindow", "OS picture-in-picture window"],
  ["onListenOsPipClose", "OS picture-in-picture window"],
  ["onOsPipChunk", "OS picture-in-picture window"],
  ["onOsPipStop", "OS picture-in-picture window"],
  ["onOsPipRestoreCursor", "OS picture-in-picture window"],
  ["onInviteCodeChange", "the invite field lives on the page a hub serves, not in the desktop shell"],
  ["onCheckHubUrl", "desktop types a hub address; the web build is served by the hub it talks to"],
  ["onOpenInDesktop", "\"open in the desktop app\" makes no sense inside the desktop app"],
  ["onGetDesktop", "the desktop download entry, same reason"],
  ["onBack", "mobile shell only"],
  ["onTotalChange", "the unread total drives the OS tray badge; a browser tab has no tray"],
  ["activeScreenShares", "desktop shows shares in its own overlay window, so it omits the in-channel viewer (ContentArea)"],
  ["screenShareViewerRef", "same: the in-channel viewer's handle"],
  ["onLiveBroken", "same: the in-channel viewer's replay request (desktop passes it to its overlay's viewer)"],
  ["screenShareTransport", "same: how the in-channel viewer receives a live (desktop passes it to its overlay's viewer)"],
  ["sessionToken", "web authenticates media URLs with the session token; desktop fetches through the shell"],
  ["outputUnsupported", "a browser that cannot pick the speakers; desktop always can"],
  ["homeHubHint", "the hub build's welcome screen"],
  ["hubUrlLocked", "the hub build's welcome screen: the hub is the page's own origin"],
  ["hubThemesDefault", "the hub build applies its hub's theme by default; multi-hub clients wait for opt-in"],
  ["closedApp", "notifications while closed are web push; desktop has none while closed"],
  ["extraCredits", "credits for what only the desktop bundle ships"],
  ["extra", "the hub build's note that the home hub list moved to the user client"],
]);

// Optional props that shape how something looks, not whether it exists.
const NOT_A_FEATURE = new Set(["className", "style", "fallback", "children", "cancelLabel", "max", "step", "loading", "background"]);

function walk(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === "__tests__") continue;
    const p = join(d, e.name).replaceAll("\\", "/");
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

const uiFiles = walk(join(ROOT, "packages/ui/src"));
const apps = {
  web: walk(join(ROOT, "apps/web/src")).map((f) => [f, readFileSync(f, "utf8")]),
  desktop: walk(join(ROOT, "apps/desktop/src")).map((f) => [f, readFileSync(f, "utf8")]),
};
// Line comments out, so a member written after one still reads as `{`/`,` led.
const stripComments = (s) => s.replace(/(^|[^:\\])\/\/.*$/gm, "$1");
const appText = Object.fromEntries(Object.entries(apps).map(([k, fs]) => [k, fs.map(([, s]) => stripComments(s)).join("\n")]));

// The text of each `<Name ...>` opening tag, for every local name.
function openingTags(src, names) {
  const tags = [];
  for (const name of names) {
    const re = new RegExp(`<${name}(?=[\\s/>])`, "g");
    let m;
    while ((m = re.exec(src))) {
      let i = m.index + m[0].length, depth = 0, quote = null;
      for (; i < src.length; i++) {
        const c = src[i];
        if (quote) { if (c === quote && src[i - 1] !== "\\") quote = null; continue; }
        if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0) break;
      }
      tags.push(src.slice(m.index, i));
    }
  }
  return tags;
}

// Local names a file uses for `component`: itself, or `X as Y`.
function localNames(src, component) {
  const names = new Set();
  if (new RegExp(`\\b${component}\\b`).test(src)) names.add(component);
  for (const m of src.matchAll(new RegExp(`\\b${component}\\s+as\\s+(\\w+)`, "g"))) names.add(m[1]);
  return [...names];
}

const stubIn = (text, name) =>
  new RegExp(`\\b${name}(?:=\\{|:)\\s*\\(\\s*[^)]*\\)\\s*=>\\s*\\{\\s*\\}`).test(text);

// "yes" | "stub" | "NO" | null (the app never renders the component).
function suppliedTo(files, component, prop) {
  let rendered = false, yes = false, stub = false;
  for (const [, src] of files) {
    const names = localNames(src, component);
    if (names.length === 0) continue;
    for (const tag of openingTags(src, names)) {
      rendered = true;
      const attrs = new Set([...tag.matchAll(/[\s{]([A-Za-z_]\w*)=/g)].map((m) => m[1]));
      if (stubIn(tag, prop)) stub = true;
      else if (attrs.has(prop)) yes = true;
      // A spread forwards whatever the spreading file was handed.
      else if (/\{\s*\.\.\.\w+/.test(tag) && new RegExp(`\\b${prop}\\b`).test(src)) yes = true;
    }
  }
  if (!rendered) return null;
  return yes ? "yes" : stub ? "stub" : "NO";
}

function suppliedByName(text, name) {
  if (stubIn(text, name)) return "stub";
  const yes = new RegExp(`\\b${name}=\\{`).test(text) || new RegExp(`\\b${name}=["']`).test(text)
    || new RegExp(`[{,]\\s*${name}\\s*:\\s*[^\\s,}]`).test(text)
    || new RegExp(`[{,]\\s*${name}\\s*[,}]`).test(text)
    || new RegExp(`\\.${name}\\s*=\\s*`).test(text)
    // method shorthand in an object literal
    || new RegExp(`^\\s*(?:async\\s+)?${name}\\s*\\([^)]*\\)\\s*(?::[^{]+)?\\{`, "m").test(text);
  return yes ? "yes" : "NO";
}

// The component whose parameter is typed `Props`: the last `function X` or
// `const X` before the first `: Props)` / `forwardRef<…, Props>`.
function takerOfProps(src) {
  const ref = src.match(/const\s+(\w+)\s*=\s*forwardRef<[^>]*\bProps>/);
  if (ref) return ref[1];
  const at = src.search(/:\s*Props\s*\)/);
  if (at < 0) return undefined;
  const before = [...src.slice(0, at).matchAll(/(?:function|const)\s+([A-Z]\w*)/g)];
  return before.at(-1)?.[1];
}

function declarations(file) {
  const src = readFileSync(file, "utf8");
  const out = [];
  for (const block of src.matchAll(/(?:interface|type)\s+(\w*(?:Props|Actions|Options|Params))\b[^{]*\{([\s\S]*?)\n\}/g)) {
    const decl = block[1];
    const isProps = decl.endsWith("Props");
    // A bare `Props` belongs to the component that takes it.
    const component = decl === "Props" ? takerOfProps(src) : decl.replace(/Props$/, "");
    for (const m of block[2].matchAll(/^\s{2}([a-z]\w*)(\??):/gm)) {
      out.push({ decl, isProps, component, prop: m[1], optional: m[2] === "?" });
    }
  }
  return out;
}

const rows = [];
const seen = new Set();
for (const f of uiFiles) {
  for (const d of declarations(f)) {
    const isCallback = /^(on|render)[A-Z]/.test(d.prop);
    if (!d.optional && !isCallback) continue;
    if (PLATFORM_BOUND.has(d.prop) || NOT_A_FEATURE.has(d.prop)) continue;
    let web = null, desktop = null;
    if (d.isProps && d.component) {
      web = suppliedTo(apps.web, d.component, d.prop);
      desktop = suppliedTo(apps.desktop, d.component, d.prop);
    }
    // Rendered by neither app: either a composing shared component passes it
    // (checked at that level) or the apps build these props as an object.
    if (web === null && desktop === null) {
      if (d.isProps && (d.decl === "Props" || !new RegExp(`\\b${d.decl}\\b`).test(appText.web + appText.desktop))) continue;
      web = suppliedByName(appText.web, d.prop);
      desktop = suppliedByName(appText.desktop, d.prop);
    }
    if (web === null || desktop === null) continue; // one app never shows it at all
    if (!d.optional && web !== "stub" && desktop !== "stub") continue;
    // Absent reads as on when the component defaults the flag to true.
    const defaultsTrue = new RegExp(`\\b${d.prop}\\s*=\\s*true\\b`).test(readFileSync(f, "utf8"));
    if (defaultsTrue) { if (web === "NO") web = "yes"; if (desktop === "NO") desktop = "yes"; }
    if (web === desktop) continue;
    if (web === "NO" && desktop === "NO") continue;
    const id = `${d.component ?? d.decl}.${d.prop}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, where: f.slice(ROOT.length + 1), web, desktop });
  }
}
rows.sort((a, b) => a.id.localeCompare(b.id));

// Known gaps, same idiom as packages/i18n's hardcoded baseline: this file is
// the to-do list, and CI fails on anything that is not already on it. Porting
// a feature means deleting its line here.
const BASELINE_PATH = join(ROOT, "scripts/parity-baseline.json");
const baselineFile = existsSync(BASELINE_PATH) ? JSON.parse(readFileSync(BASELINE_PATH, "utf8")) : { known: {} };
const baseline = new Map(Object.entries(baselineFile.known ?? {}));
const fresh = rows.filter((r) => !baseline.has(r.id));
const known = rows.filter((r) => baseline.has(r.id));
const stale = [...baseline.keys()].filter((id) => !rows.some((r) => r.id === id));

if (known.length > 0) {
  console.log(`${known.length} known parity gaps (scripts/parity-baseline.json):`);
  for (const r of known) console.log(`  ${r.id.padEnd(52)}web ${r.web.padEnd(5)}desktop ${r.desktop.padEnd(5)}${baseline.get(r.id)}`);
  console.log("");
}
if (stale.length > 0) {
  console.error("Closed gaps still listed in scripts/parity-baseline.json — delete them:");
  for (const id of stale) console.error("  " + id);
}
if (fresh.length === 0 && stale.length === 0) {
  console.log("parity OK: no new shared feature prop reaches only one client.");
  process.exit(0);
}
if (fresh.length > 0) {
  console.error(`${fresh.length} shared props are not supplied by both apps\n`);
  console.error("component.prop".padEnd(52) + "web".padEnd(6) + "desktop".padEnd(9) + "declared in");
  for (const r of fresh) console.error(r.id.padEnd(52) + r.web.padEnd(6) + r.desktop.padEnd(9) + r.where);
  console.error(
    "\nA missing prop is a hidden control, not an error - that is what makes it quiet."
      + "\nSupply it, add it to PLATFORM_BOUND or NOT_A_FEATURE with the reason, or list it"
      + "\nin scripts/parity-baseline.json with the issue that will port it.",
  );
}
process.exit(1);
