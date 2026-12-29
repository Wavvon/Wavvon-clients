---
name: wire-format-change
description: Checklist for changing a signed envelope or the backup format — which repos implement it, the version-tag rule, and what "done" means. Use whenever an envelope layout, signing bytes or the .wavvon-backup format changes, or the clients need a new one.
---

# Changing a wire format

The signing bytes of every Wavvon envelope are implemented in the server and in
each SDK, and all of them must agree byte-for-byte. **None of it is in this
repository**: the web client uses `@wavvon/sdk`, the desktop shell the
`wavvon-sdk` and `wavvon-identity` crates. Getting a layout wrong doesn't
produce a compile error — it produces signatures one side rejects, in
production, on someone else's hub.

| Where | Repo | File |
|---|---|---|
| **Authority** | Wavvon-server | `crates/identity/src/` |
| **Vectors (data)** | Wavvon-server | `crates/identity/wire-vectors.json`, asserted by `tests/wire_vectors.rs` |
| JS SDK (the web client's implementation) | Wavvon-sdk-js | `src/auth.ts`, `identityWire.ts`, `dmCrypto.ts`, `prefsBlob.ts`, `backup.ts`; `test/conformance.test.ts` |
| Rust SDK (the desktop shell's) | Wavvon-sdk-rust | `src/`, on a pinned `wavvon-identity`; `tests/conformance.rs` |
| The other SDKs | Wavvon-sdk-{python,dotnet,go,java} | their conformance tests read the same JSON |
| Vendored vectors | Wavvon-clients (here) | `wire-vectors/wire-vectors.json` + `wire-vectors/SOURCE` (the server commit) |
| Human-readable spec | Wavvon-docs | `docs/wire-format.md` |

**Never write signing or encryption code here.** If the SDK lacks something a
client needs, it is added to the SDK.

**The vectors are data, and this repo holds a byte-identical copy**, which the
Rust tests here assert; no test spells an expected output out. The copy
is refreshed only by `node scripts/sync-wire-vectors.mjs [ref]` (default
`develop`), which downloads the server's file and records the resolved commit
in `wire-vectors/SOURCE`. Never edit the JSON by hand:
`scripts/check-wire-vectors.mjs` runs in CI and fails unless the copy matches
the server at `SOURCE` byte for byte.

The `.wavvon-backup` format follows the same discipline: the JS and Rust SDKs
assert one fixed vector, and `apps/desktop/src-tauri/src/backup.rs` asserts it
once more through the shell.

## The rule that makes this safe

**Never change the layout under an existing version tag.** The tag
(`wavvon/<name>/v1\0`) is part of the signing bytes. A changed layout needs a
**new tag** — `wavvon/subkey-cert/v2\0` — so an old verifier rejects the new
format cleanly instead of computing a different hash over the same bytes and
reporting "invalid signature" for a reason nobody can find.

Deployments are **not** synchronized. Every hub serves its own baked-in copy of
the web client, and that copy talks to other hubs — the client served by hub A
is talking to hubs B and C. So at any moment there are old verifiers and new
signers in the same network. A new version must be introduced additively: emit
the old version until the floor moves, accept both.

## Order of operations

The change starts in the server repo, even when the symptom showed up here.

1. **Decide whether this needs a new version tag at all.** Adding a field to an existing layout does. Adding a new envelope type doesn't touch existing ones.
2. **Change the authority** — Wavvon-server `crates/identity/src/` — and add vectors to `crates/identity/wire-vectors.json`, keeping the old ones. Land it on the server's `develop` first: the clients sync from a commit.
3. **Update the spec** in Wavvon-docs `docs/wire-format.md` (envelope layout + fixed inputs). That's what the SDKs implement *against*.
4. **Implement it in the SDKs**, JS and Rust first since the clients run on them, asserting the new vector in each conformance test. Then pin them here: `node scripts/pin-sdk.mjs <sha>` and `pnpm install` for JS, the `rev` in `apps/desktop/src-tauri/Cargo.toml` for Rust. Run `node scripts/sync-wire-vectors.mjs [ref]` to vendor the new JSON. Never paste expected hex into a test file.
5. **Gate on capability, never on version.** If the client must know whether a hub speaks the new format, ask `hubSupports(hubId, cap)` / `activeHubSupports(cap)` and treat unknown as false. The capability string is added on the server side in the same change.
6. **Run every vector suite**: `npm run check` in the JS SDK, `scripts/check` in the Rust SDK, `cargo test --workspace` and `node scripts/check-wire-vectors.mjs` here, and `cargo test -p wavvon-identity` in the server repo.
7. `pnpm typecheck` from the repo root — a changed wire type ripples into callers.

## What "done" means

All vector suites green, the spec updated, the clients pinned to SDKs that have
the change, and the capability gate in place if it is observable to a client. A
change that has not reached every SDK is **not** done, and saying which are
outstanding is part of the deliverable, not a footnote.

If you cannot reach the server repo (not checked out, no permission), stop and
say exactly which pieces are outstanding and which files they live in.

> This checklist is duplicated in Wavvon-server as the same skill, on purpose:
> each repo has to be usable alone. If you change one, change both.
