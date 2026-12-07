// Find translation keys the code asks for that the catalog does not have.
//
// `find-unused-keys.mjs` catches a key nobody reads; this is the other
// direction, a read of a key nobody wrote. A missing key renders as the raw
// key string, which no test notices (Wavvon-clients#631).
//
//   node find-missing-keys.mjs            # check
//   node find-missing-keys.mjs --baseline # accept the current template calls
//
// Two failures:
//   1. `t("x.y")` or `i18nKey="x.y"` whose key is absent from en.json.
//   2. A `t(`...${v}...`)` call. The unused-key finder cannot see a key built
//      at runtime, so deleting one of its values goes unnoticed. Use a literal
//      lookup table (`const LABEL = { a: "x.a" } as const; t(LABEL[v])`).
//      Template calls that already existed are listed in the baseline; it only
//      ratchets down.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const BASELINE = join(here, "template-keys-baseline.json");
const repoRoot = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();

const catalog = new Set(Object.keys(JSON.parse(readFileSync(join(here, "en.json"), "utf8"))));

const files = execSync('git ls-files "*.ts" "*.tsx"', { encoding: "utf8", cwd: repoRoot })
  .split("\n")
  .filter((f) => f && !f.startsWith("packages/i18n/") && !/(^|\/)(e2e|__tests__)\//.test(f) && !/\.test\.tsx?$/.test(f) && existsSync(join(repoRoot, f)));

const KEY_SHAPE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)+$/;
const LITERAL_CALL = /\bt\(\s*(["'])([^"'\n]*)\1/g;
const TEMPLATE_CALL = /\bt\(\s*`([^`]*\$\{[^`]*)`/g;
const KEY_PROP = /\bi18nKey=(?:"([^"]*)"|\{\s*"([^"]*)"\s*\})/g;

const lineOf = (src, index) => src.slice(0, index).split("\n").length;

const missing = [];
const templates = [];
for (const f of files) {
  const src = readFileSync(join(repoRoot, f), "utf8");
  for (const m of src.matchAll(LITERAL_CALL)) {
    if (KEY_SHAPE.test(m[2]) && !catalog.has(m[2])) missing.push(`${f}:${lineOf(src, m.index)}  ${m[2]}`);
  }
  for (const m of src.matchAll(KEY_PROP)) {
    const key = m[1] ?? m[2];
    if (KEY_SHAPE.test(key) && !catalog.has(key)) missing.push(`${f}:${lineOf(src, m.index)}  ${key}`);
  }
  for (const m of src.matchAll(TEMPLATE_CALL)) templates.push({ id: `${f} :: ${m[1]}`, at: `${f}:${lineOf(src, m.index)}` });
}

const ids = [...new Set(templates.map((t) => t.id))].sort();

if (process.argv.includes("--baseline")) {
  writeFileSync(BASELINE, JSON.stringify({ total: ids.length, calls: ids }, null, 2) + "\n");
  console.log(`baseline written: ${ids.length} template-literal key calls`);
  process.exit(missing.length ? 1 : 0);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { calls: [] };
const allowed = new Set(baseline.calls);
const added = templates.filter((t) => !allowed.has(t.id));

let failed = false;
if (missing.length) {
  failed = true;
  console.error(`Translation keys the code asks for but en.json lacks:\n\n${missing.map((l) => "  " + l).join("\n")}\n`);
}
if (added.length) {
  failed = true;
  console.error(`New template-literal t() calls. A key built at runtime is invisible to find-unused-keys:\n`);
  console.error([...new Set(added.map((t) => `  ${t.at}  ${t.id.split(" :: ")[1]}`))].join("\n"));
  console.error(`\nUse a literal lookup table instead: const LABEL = { a: "x.a" } as const; t(LABEL[v]).`);
}
if (failed) process.exit(1);

const gone = baseline.calls.filter((c) => !ids.includes(c)).length;
console.log(
  `No missing translation keys, no new template-literal calls. ${ids.length} legacy template calls remain` +
    (gone ? ` (${gone} fewer than the baseline — run --baseline to bank it).` : "."),
);
