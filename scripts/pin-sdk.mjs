#!/usr/bin/env node
// Pins @wavvon/sdk to one Wavvon-sdk-js commit in every package that uses it.
//
//   node scripts/pin-sdk.mjs <full-commit-sha>
//   pnpm install
//
// While the clients move onto the SDK they take it from GitHub, not npm
// (decisions.md, "Our clients are built on the SDKs"). A git dependency has
// to build on install, and pnpm only lets it if pnpm-workspace.yaml's
// allowBuilds names the exact tarball, sha included: the dependency and that
// line must move together, which is all this script does.

import { readFileSync, writeFileSync } from "node:fs";

const sha = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(sha ?? "")) {
  console.error("usage: node scripts/pin-sdk.mjs <full 40-character commit sha>");
  process.exit(1);
}

const PACKAGES = ["apps/web/package.json", "apps/desktop/package.json", "packages/ui/package.json", "packages/core/package.json"];
const SPEC = `github:Wavvon/Wavvon-sdk-js#${sha}`;
const ALLOW = `'@wavvon/sdk@https://codeload.github.com/Wavvon/Wavvon-sdk-js/tar.gz/${sha}': true`;

function rewrite(path, fn) {
  const raw = readFileSync(path, "utf8");
  const nl = raw.includes("\r\n") ? "\r\n" : "\n";
  const next = fn(raw.replace(/\r\n/g, "\n"));
  writeFileSync(path, next.replace(/\n/g, nl));
}

for (const path of PACKAGES) {
  rewrite(path, (text) => {
    const pkg = JSON.parse(text);
    pkg.dependencies["@wavvon/sdk"] = SPEC;
    pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
    return JSON.stringify(pkg, null, 2) + "\n";
  });
}

rewrite("pnpm-workspace.yaml", (text) => {
  const lines = text.split("\n").filter((l) => !l.trim().startsWith("'@wavvon/sdk@"));
  const at = lines.findIndex((l) => l.trim() === "allowBuilds:");
  if (at < 0) throw new Error("pnpm-workspace.yaml has no allowBuilds: section");
  lines.splice(at + 1, 0, `  ${ALLOW}`);
  return lines.join("\n");
});

console.log(`@wavvon/sdk pinned to ${sha}; now run pnpm install.`);
