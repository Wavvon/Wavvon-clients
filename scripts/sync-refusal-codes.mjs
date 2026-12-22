// Vendors the hub's refusal registry (Wavvon-server crates/hub/refusal-codes.json,
// the single authority) into packages/i18n/, byte for byte, records the commit
// it came from, and writes the English catalogue's `refusal.<code>` keys from
// its templates. The other languages translate those keys like any other.
//
//   node scripts/sync-refusal-codes.mjs [ref]     (default ref: develop)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { englishCatalogue } from "./refusalCatalogue.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "packages", "i18n");
const ref = process.argv[2] ?? "develop";

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": "wavvon-clients-sync" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

const { sha } = await (await get(`https://api.github.com/repos/Wavvon/Wavvon-server/commits/${ref}`)).json();
const body = Buffer.from(
  await (await get(`https://raw.githubusercontent.com/Wavvon/Wavvon-server/${sha}/crates/hub/refusal-codes.json`)).arrayBuffer(),
);
const entries = JSON.parse(body.toString("utf8"));
writeFileSync(join(DIR, "refusal-codes.json"), body);
writeFileSync(join(DIR, "refusal-codes.SOURCE"), `${sha}\n`);

const enPath = join(ROOT, "packages", "i18n", "en.json");
const raw = readFileSync(enPath, "utf8");
const nl = raw.includes("\r\n") ? "\r\n" : "\n";
const en = JSON.parse(raw);
// The catalogue keeps its order; the refusal keys sit at its end, in code order.
const next = Object.fromEntries(Object.entries(en).filter(([k]) => !k.startsWith("refusal.")));
Object.assign(next, englishCatalogue(entries, en));
writeFileSync(enPath, `${JSON.stringify(next, null, 2)}\n`.replace(/\n/g, nl));
console.log(`refusal-codes.json synced from Wavvon-server ${ref} @ ${sha}: ${entries.length} codes`);
