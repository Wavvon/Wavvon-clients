// Fails if packages/i18n/refusal-codes.json differs from the hub's registry at
// the commit in packages/i18n/refusal-codes.SOURCE, or if the English catalogue's
// `refusal.<code>` keys do not match it. Re-sync with sync-refusal-codes.mjs.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { englishCatalogue } from "./refusalCatalogue.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "packages", "i18n");
const sha = readFileSync(join(DIR, "refusal-codes.SOURCE"), "utf8").trim();
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`packages/i18n/refusal-codes.SOURCE is not a commit sha: ${sha}`);

const url = `https://raw.githubusercontent.com/Wavvon/Wavvon-server/${sha}/crates/hub/refusal-codes.json`;
const res = await fetch(url);
if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
const upstream = Buffer.from(await res.arrayBuffer());
const local = readFileSync(join(DIR, "refusal-codes.json"));
if (!upstream.equals(local)) {
  console.error(`packages/i18n/refusal-codes.json differs from Wavvon-server @ ${sha}.`);
  console.error("Do not edit it by hand: run node scripts/sync-refusal-codes.mjs [ref].");
  process.exit(1);
}

const en = JSON.parse(readFileSync(join(ROOT, "packages", "i18n", "en.json"), "utf8"));
const want = englishCatalogue(JSON.parse(local.toString("utf8")), en);
const have = Object.fromEntries(Object.entries(en).filter(([k]) => k.startsWith("refusal.")));
const wrong = [
  ...Object.keys(want).filter((k) => have[k] !== want[k]),
  ...Object.keys(have).filter((k) => !(k in want)),
];
if (wrong.length) {
  console.error(`en.json's refusal keys do not match the registry: ${wrong.slice(0, 10).join(", ")}`);
  console.error("Run node scripts/sync-refusal-codes.mjs [ref].");
  process.exit(1);
}
console.log(`refusal-codes.json matches Wavvon-server @ ${sha}; ${Object.keys(want).length} English messages`);
