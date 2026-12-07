// Writes key-history.json: for every current English key, the first release
// whose catalogue carried it. The translation editor reads it to list the keys
// added since the release a pack was made against ("Nuove dalla 0.10"); a key
// that is in no release is unreleased. Run it when a release is tagged.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
const semver = (v) => v.split(".").map(Number);
const compare = (a, b) => semver(a).reduce((d, n, i) => d || n - semver(b)[i], 0);

const current = Object.keys(JSON.parse(readFileSync(join(here, "en.json"), "utf8"))).filter((k) => !k.startsWith("_"));
const tags = git("tag", "--list", "v*").split("\n").filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
const versions = [];
const added = {};
const seen = new Set();
for (const tag of tags.sort((a, b) => compare(a.slice(1), b.slice(1)))) {
  let catalogue;
  try {
    catalogue = JSON.parse(git("show", `${tag}:packages/i18n/en.json`));
  } catch {
    continue;
  }
  const version = tag.slice(1);
  const fresh = current.filter((k) => k in catalogue && !seen.has(k));
  fresh.forEach((k) => seen.add(k));
  versions.push(version);
  added[version] = fresh;
}
writeFileSync(join(here, "key-history.json"), `${JSON.stringify({ versions, added })}\n`);
console.log(`${versions.length} releases, ${seen.size} of ${current.length} keys released`);
