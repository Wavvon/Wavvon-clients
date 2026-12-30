# CLAUDE.md

Guidance for Claude Code (claude.ai/code) working in this repository.

## What this repo is

The **Wavvon clients** — one pnpm + Cargo workspace holding the web client, the
desktop client, and everything they share. Wavvon is a self-hosted, federated
voice+text community platform. This repo is self-contained: you can clone, build
and run the clients from it alone (you need a hub to talk to — see below).

```
apps/web/           Vite + React 19. THE delivery target and source of truth.
apps/desktop/       Tauri 2 + React 19, multi-account. src-tauri/ is the Rust shell.
packages/ui/        ~110 shared components + the single canonical styles.css.
packages/core/      Platform-agnostic TS: hub wire types, parsing, formatting. No crypto: that is @wavvon/sdk.
packages/i18n/      i18next catalogs (en/it/es/de).
crates/voice/       Rust audio pipeline used by the desktop shell.
```

Sibling repos (you don't need them checked out):

| Repo | Contents |
|---|---|
| [Wavvon-server](https://github.com/Wavvon/Wavvon-server) | Hub server, farm, the `identity` wire-format crate |
| [Wavvon-discovery](https://github.com/Wavvon/Wavvon-discovery) | Optional public hub directory site |
| [Wavvon-docs](https://github.com/Wavvon/Wavvon-docs) | Architecture wiki (70+ docs) + `openapi.yaml` |

**Read the wiki before grepping.** Start at
[docs/README.md](https://github.com/Wavvon/Wavvon-docs/blob/main/docs/README.md)
for the reading order. Wiki links below point at that repo; clone it alongside
this one if you want them offline.

Commit to **`develop`**. See `CONTRIBUTING.md`.

> A Tauri 2 Android client (`apps/android`) was removed 2026-07-12 — too far
> behind to maintain; slated for a clean-slate rewrite when mobile is
> prioritized. Build/native learnings are preserved in the wiki's
> `android-rewrite-notes.md`. Don't re-add Android without that being the
> explicit task.

---

## One codebase, two builds: the hub build and the user build

`apps/web` builds twice from the same source. The **user build** (`dist`) is
the multi-hub one, hosted next to the directory; the **hub build**
(`dist-hub`) is what a hub serves from its own origin, and it shows one hub
with no notion of a *list* of hubs. The hub build is the user build **minus**
entry points, which is why it is a flag and not a second app.

- `MULTI_HUB` in `apps/web/src/constants.ts`, from `VITE_BUILD_TARGET` via
  `.env.hub` and `--mode hub`. The comparison is a literal, so it folds and
  the dropped screens leave the bundle. Gate new multi-hub surface on it —
  and derive from it (`USER_CLIENT_URL`, `DISCOVERY_URL` already do) rather
  than re-reading the env var.
- Dropped in the hub build: the `+` menu, AddHubModal, the create-hub wizard,
  the directory, the home-hub editor. **Kept**: everything cross-hub that
  routes through the hub itself — alliance channels, messages, forum, *and*
  alliance voice, whose visit opens a session with the owning hub. Defining
  the flag as "one origin only" breaks alliance voice.
- `scripts/check-hub-build.mjs` asserts three **code-only** markers are in
  `dist` and absent from `dist-hub`. i18n keys are useless as markers — every
  catalogue is in both builds (English in the entry chunk, the others as
  chunks loaded on demand). Some marker classes carry no styling
  and exist only to be grepped (`home-hubs-section`); renaming one turns the
  check green and meaningless, and deleting a screen takes its marker with it
  — that is how the check went red once after the create-hub removal.

Both builds come from one commit, which is what makes "version-matched" true
by construction. Rationale: the docs wiki's `decisions.md`, "Two web clients:
one per hub, one per user".

## A client cannot create a hub, and knows nothing about farms

A hub exists because somebody ran the binary on their own server. There is no
flow in any client that makes one — no wizard, no bootstrap token, no "create"
entry beside "join". The `+` in the hub sidebar joins, and that is all it does.

**A farm is a server-side aggregate of hubs and is never a client concept.**
The farm admin panel, its settings page, quotas, creation policy and the
provisioning commands are all gone from web, desktop and the Tauri shell. Don't
add a farm noun back to this repo.

Two things survive that carry the word, and both are deliberate:

- `farm_url` on the hub's `/info` response. That is the hub telling a client
  its canonical address, and renaming it is a **wire-format change** — three
  mirrors and the shared test vectors, per the `wire-format-change` skill. Not
  something to tidy up in passing.
- `splitHubPathPrefix` in `packages/core/src/parseHubInput.ts`. One host can serve
  several hubs under `/hub/<slug>` paths, and a client has to parse that to
  join them. It handles a URL shape, not a feature.

`recovery.rs` in the Tauri shell used to be `farm.rs`: identity recovery and
key rotation had only ever been filed there by accident.

---

## Commands

From the repo root:

```bash
pnpm build          # build all packages + apps
pnpm typecheck      # tsc --noEmit across every project — run this before declaring done
```

Shared package suites:

```bash
cd packages/core && pnpm test    # parsing, formatting, hub wire types
cd packages/ui && pnpm test      # component/util suites
```

Web app (`apps/web`):

```bash
npm run dev
npm run build        # tsc && vite build              -> dist      (user build)
npm run build:hub    # tsc && vite build --mode hub   -> dist-hub  (hub build)
npm run typecheck
npm run test
npm run check-i18n   # translation coverage
npm run check-hardcoded  # no NEW hardcoded UI strings (baseline-gated)
node scripts/check-hub-build.mjs   # asserts the hub build really dropped the screens
```

Desktop app (`apps/desktop`):

```bash
npm run dev          # Tauri dev with live-reload (opens the window)
npm run dev:web      # frontend only (Vite on 1420, no Tauri shell)
npm run build        # tsc + vite build + Tauri binary
npm run typecheck
npm run test
```

Desktop Rust shell only:

```bash
cd apps/desktop/src-tauri && cargo check && cargo test
```

**The SDKs.** Every call to a hub goes through
[Wavvon-sdk-js](https://github.com/Wavvon/Wavvon-sdk-js) (`@wavvon/sdk` on
npm) or [Wavvon-sdk-rust](https://github.com/Wavvon/Wavvon-sdk-rust)
(`wavvon-sdk` on crates.io), with `wavvon-identity` from crates.io (the docs
wiki's `clients-on-sdks.md`). A release of the clients takes registry versions
only, so the SDKs are released first. Between releases `develop` may pin an
unreleased SDK commit while a change needs it: `node scripts/pin-sdk.mjs <sha>
&& pnpm install` for JS (pnpm 11 builds a git dependency only if
`pnpm-workspace.yaml`'s `allowBuilds` names the exact tarball, so the script
moves both), a `git`/`rev` dependency in `apps/desktop/src-tauri/Cargo.toml`
for Rust.

To actually run and drive the web client, use the **`run-web`** skill in
`.claude/skills/`; for two-client voice testing, **`voice-e2e`**. You need a hub:
either point at one you run yourself (see the
[Wavvon-server](https://github.com/Wavvon/Wavvon-server) repo) or at any hub you
have an invite to.

---

## Architecture

### Shared packages

- **`core`** — platform-agnostic TypeScript: the hub's JSON shapes, invite/URL parsing, formatting, reconnect backoff. No React. Has a vitest suite. Keys, signatures, DM encryption, backup and archive files, pairing and proof-of-work are **not** here: they come from `@wavvon/sdk`, and a second copy is not to be added.
- **`ui`** — THE component home: shared React 19 components (message stream, composer, sidebars, `ContentArea`, `HubAdminPage` + admin sections, `ChannelSettingsModal`, `SettingsShell` + tabs, events/polls/forum, recovery, backup), the single canonical `styles.css`, and shared utils/workers. Has a vitest suite.
- **`i18n`** — i18next + i18next-icu, shared catalogs (en/it/es/de).

### Apps

**`apps/web`** — Vite + React 19, no Tauri. Multi-account identities in IndexedDB
plus `wavvon:acct:<pubkey>:*` localStorage namespaces. `src/platform/` provides
the HTTP/WebSocket adapter. **Web is the delivery target and source of truth.**

**`apps/desktop`** — Tauri 2 + React 19, multi-account: a `~/.wavvon/accounts.json`
registry plus one directory per account (identity, pairing, home hubs, DM ratchet
state, per-account local store); `AccountRoot.tsx` remounts
`<App key={activeAccountId}>` on switch with a voice guard. Rust side in
`src-tauri/src/` — notable modules: `accounts.rs` (registry + purge-on-remove),
`backup.rs` (.wavvon-backup, must match the core test vector), `identity.rs`
(wire mirror), `soundboard.rs`, `local_store.rs` (per-account vs device-global
split), plus one file per command domain.

### `crates/voice` — Rust audio pipeline

Used by the desktop shell. Chain: cpal (capture/playback) -> nnnoiseless
(RNNoise denoise) -> soundboard clip mixing (`soundboard.rs`: Ogg-Opus demux +
decode, summed post-denoise so RNNoise can't eat the clip) -> audiopus (Opus
encode/decode) -> ringbuf (bridges the real-time audio thread and tokio async)
-> encoded Opus packets out (`OutFrame`), opened packets in (`InFrame`).

What carries those packets is not in the pipeline. A room is joined, keyed,
sealed, opened and paced by `wavvon-sdk`'s `Voice` (`apps/desktop/src-tauri/src/voice_room.rs`
feeds it the pipeline's packets from a task on the audio thread's runtime, so a
busy command path never delays a frame, and turns its typed events back into
the webview events). The hub socket's event stream is lent to the room
(`Client::join_voice_on`) for as long as it lasts. Mute is the pipeline's, never the
room's `set_self_state` (that would stop the soundboard too); the self-state
report is the frontend's own frame on the same socket. The SDK seals one 20 ms
frame per packet, so the pipeline encodes 20 ms and no frame-duration setting is
offered (web's encoder is fixed at 20 ms too).

**A channel an allied hub owns is a channel of ours.** The client asks its own
hub at the ordinary paths and that hub forwards, so nothing in a screen or a
command asks whose channel it is, except for what the owner alone may do
(channel settings, shown disabled with the reason). Live media is the one thing
that does not pass through our hub: for a voice room, its cameras and its shares
the client opens a *visit*, one session with the owning hub per room, shared and
counted (`platform/allianceVisit.ts` on web, `utils/allianceVisit.ts` over
`src-tauri/src/visits.rs` on desktop). Its id, `visit:<channel>`, stands wherever
a hub id does. Someone who is also a member of the owning hub is sent to their
own session there instead, since that hub refuses writes relayed for its own
members.

**Every identity goes through the SDK.** A room is always joined with
`join_voice_on_as` / `join_voice_as` and a `DhSigner` from
`AuthCredentials::dh_signer(canonical)` (`auth_creds.rs`), because the hub
accepts a DH record only under the key it seated the session as. The client's
own DH key (the seed's, or a paired device's canonical scalar via
`Identity::device`) is the one peers find under the signer's name. An
entropy-holding identity seated as its master signs with the master; one seated
as itself, with its own key; a paired device holds no key that can sign, so it
signs with `PublishedDhRecord` (a zero signature that only passes when the
enrolling device already published the record). There is no second carrier: the
shell's own WebRTC/key-distribution path (`legacy.rs`, `transport.rs`, `crypto.rs`,
`voice_keys.rs`) is gone.

---

## The sharing model

This is the part most likely to trip you up.

- **Web is the source of truth.** New components ship straight into `packages/ui`.
- **Desktop opens a mini-app in a native window** (`open_mini_app`) where web promotes it to `GameModal`. Same `app_open` event, different presentation, and not a parity gap — do not "fix" it by adding the modal to desktop.
- **A shared component hides a control when its optional prop is absent**, which is how a feature goes missing on one client with nothing failing. `pnpm run check-parity` (`scripts/check-parity-props.mjs`) reads, per shared component, the attributes each app writes where it renders it, and lists every optional prop (and action-object member) only one app supplies, plus any callback one app passes as an empty arrow while the other does real work. `PLATFORM_BOUND` and `NOT_A_FEATURE` in the script hold the deliberate differences, each with its reason; `scripts/parity-baseline.json` holds the known gaps by `Component.prop` with their issue, and CI fails on anything new and on a listed gap that has closed. Porting a feature means deleting its line from the baseline.
- Components in `packages/ui` are **prop-only**: no closures over App state, no app imports, no platform imports. Data access travels in through callback / actions-object props (`ForumActions`, `MessageRowActions`, ...). Platform-bound features are optional props an app may omit.
- Parity work on an existing component means **hoisting the web copy into `packages/ui`** and adapting desktop — not hand-porting into desktop's own copy.
- When the two clients diverge on a feature, converge on the **union**. No shipped capability gets dropped.
- Only `App.tsx` (the real state orchestrator), the `PinnedMessages` pair, and per-app action-wiring wrappers stay app-local.
- `packages/ui/src/hooks/` holds shared hooks, but only **network-free** ones — UI state machines. Anything that fetches stays in the app.

**Platform adapter contract.** Desktop calls
`invoke<T>('command_name', { argName: value })` from `@tauri-apps/api/core`
(camelCase args; Tauri translates to snake_case) and subscribes with
`listen<T>('event_name', handler)`, storing the unlisten for cleanup. Web has no
Tauri runtime — `apps/web/src/platform/` provides HTTP/WebSocket equivalents.
When a shared component gains a new platform dependency, **wire both sides**: a
web `platform/commands/` wrapper and a desktop Tauri command — or an optional
prop plus a precise gap note in the wiki's `client-parity.md`.

---

## Non-obvious constraints

**Wire-format changes are cross-repo operations, and no signing code lives here.**
The web client signs and encrypts with `@wavvon/sdk`, the desktop shell with the
`wavvon-sdk` and `wavvon-identity` crates. A new envelope or layout is added to the
server's `identity` crate, then to the SDKs, then reaches the clients as a new pin
(`node scripts/pin-sdk.mjs <sha>` for JS, `rev` in `src-tauri/Cargo.toml` for
Rust). `wire-vectors/wire-vectors.json` is a byte-identical copy of the server's
vectors, which the Rust tests here still assert; it is synced only by
`node scripts/sync-wire-vectors.mjs [ref]` and held to `wire-vectors/SOURCE` by
CI. Use the **`wire-format-change`** skill.

**Every device holds a subkey cert; only the master holds the controller key.**
"Is this the master?" is `isMaster` on the SDK's `IdentityKeys` (the key file
carries `controller_seed_hex` on the master only), never "has a cert". Only
the master signs certs, unlinks, the home hub list, the recovery policy,
transfers and cancels; a linked device shows those controls disabled with
"Only your master device (…) can …", never hidden.

**Nothing picks a home hub.** An identity starts with none; until the user
chooses one in Settings → Identity & recovery, DMs, linking, synced prefs and
recovery are shown disabled with "Choose a home hub first". Do not add an
automatic designation back — it was removed on purpose
(Wavvon-docs `identity-control-ux.md` §1-2).

**Tauri command shape**: `#[tauri::command]`, return `Result<T, String>`, never
unwrap inside. JS calls use camelCase. **Omitted-vs-null trap**: Tauri collapses
"arg omitted" and "arg explicitly null" into the same Rust `None` — for hub PATCH
routes with tri-state semantics, build the JSON body inserting only `Some`
fields, or unrelated updates will wipe fields (this bit twice: role color/icon,
banner sources).

**Desktop file storage**: per-account JSON files under
`~/.wavvon/accounts/<pubkey>/` via the `accounts.rs` path helpers (the old flat
`~/.wavvon/*.json` layout is legacy and ignored); device-global files
(voice/appearance) stay at the root — match the split in `local_store.rs`.

**Never branch on the hub's `version`.** `GET /info` carries `capabilities`, a
list of feature strings; ask `hubSupports(hubId, cap)` /
`activeHubSupports(cap)` (web `platform/session.ts`) and treat unknown as false.
Each hub serves its own baked-in copy of the web client and that copy is
multi-hub — the client served by hub A talks to hubs B and C, so there is no
"client and server update together".

**Paginated endpoints need a client that pages.** The hub's list dialect is an
array plus `limit` and a keyset cursor. Walk to exhaustion rather than trusting
one page — that is why `fetchAllUsers` (web) and `list_users` (desktop) loop.

**Silent fallthroughs are the bug class to watch for here.** Desktop's WebSocket
event enum matched unknown types as `Other => {}`, so four hub features were
simply absent with no symptom, for months. When you add a catch-all arm, make the
unknown case say something.

**Its sharpest form: a transient failure read as a definitive answer.** Four
bugs on 2026-09-07 were one shape — a `catch` that turned "could not ask" into
"the answer is no", where the caller could not tell the difference:

- `restorePersistedHubs` dropped a hub whose startup re-auth met a 429, so the
  user's communities vanished and the welcome screen came back;
- the socket asked for a fresh token past its retry threshold and `return`ed
  without arming its own retry, so a re-auth that failed ended the session in
  place while the UI still said "Reconnecting…";
- `fetchDhKey` answered `null` for both "no key published" and "the request
  failed", and `sendDm` read `null` as "cannot encrypt" — so a rate-limited
  moment sent a DM **in the clear**;
- and the demo bot exited outright on a 429 while waiting to be invited.

**Its cross-hub cousin, 2026-09-10: a lookup pointed at the wrong hub.** In an
alliance voice room every other participant is a member of the *owning* hub and
a stranger to ours, and a DH key is published per hub — so resolving peers
through `activeSession()` answered 404, which voice key distribution reads as
the (correct, deliberate) "skip this peer". Nobody could wrap for anybody, and
the room came up silent with every assertion green. Two rules fall out: a
lookup that happens *during* an alliance visit belongs to the visited hub,
not the active session (on web the SDK's visitor client does it:
`platform/allianceVisit.ts`); and anything we
publish for peers to read has to be published **where those peers will look**,
which for a visit means the hub we just authenticated to with a room-only
token. The hub's visitor allowlist had carried both DH routes from the start
for exactly this.

The tell is a fallback that is indistinguishable from a legitimate state:
empty list, no key, not a member, disconnected. When you write one, ask what
else produces that state — and if a network failure is on the list, either
retry it or refuse. **Refusing is the safe direction on anything touching
confidentiality**: `sendDm` now takes no answer over a guess. The lenient
reading stays only where a failure and an absence genuinely mean the same
thing (voice key distribution skips that peer either way), and says so.

**Two-axis state model.** Community-axis state (channels, messages, roles) lives
on community hubs. Personal-axis state (prefs, DM history, block/mute/ignore,
home hub list, custom themes, drafts) lives on the user's home hub(s). Don't mix
them.

**Identity is a key-controlled stable id, not an account.** No email, no
password, no username. One master device holds the controller key and signs a
sequence-numbered control chain kept on the user's home hubs; linked devices
hold signed subkey certs; recovery is by guardians the user picks (one is
enough: "simple recovery"), verified at any home hub. The phrase is one guardian, not the identity
(decisions.md, "Identity control: a stable id, one master device, recovery by
guardians"). Devices link by QR/code (`createPairingOffer` → claim → the
master approves after comparing fingerprints, with an idle limit and optional
DM history). `.wavvon-backup` holds only the identity id, its label and the
home hub list: importing it fills in the recover screen, it restores nothing.
Both clients are multi-account; the account id is the identity id, and
account lists are device-local and never synced to a hub.

---

## Tests

vitest suites in `packages/core`, `packages/ui`, `apps/web`, `apps/desktop`. The
desktop Rust shell has `cargo test` under `apps/desktop/src-tauri`.

**Unit suites are not enough for cross-client flows.** A set of recovery bugs in
July 2026 passed every suite and was caught only by driving the real apps. Use
the `run-web` skill; say plainly when you could not verify something visually.

**Every browser in the live suite is one address to the hub: 127.0.0.1.**
Three things follow, and each has cost a red run:

- The hub's per-IP write limiter (a burst of 30, then 10 a second) is shared
  by every spec before yours, and its per-sender cap is 30 messages a minute.
  A spec that writes in bulk posts from fresh members and paces itself (P71).
- Anything keyed on the client's address sees one address for everyone. The
  hub's ban-evasion flag ignores loopback for exactly that reason; before it
  did, one spec's ban held every later spec's newcomer pending, and the suite
  hung for an hour.
- Hub-wide admission state outlives the spec that set it. A spec that enables
  a join application, `require_approval` or a lobby switches it off again in
  `finally` (P72, P73), or every later newcomer waits for review.

A spec that can `test.skip` on a missing capability proves nothing if it
skipped: compare the `skipped` count against the previous run before reading
a green `live` as coverage.

**And an e2e that asserts hub-pushed state proves admission, not delivery.**
Every media spec here used to stop at a roster row, a video tile or a
screen-share panel — all of which render from what the hub broadcasts over the
WebSocket, so they pass identically whether the media arrived or none of it
did. Two complete voice failures hid behind exactly that (shipped log,
2026-09-10): every voice spec green, and nobody could hear anybody.

The fix is to assert on something that only a decoded frame can move.
`videoWidth` is read off a decoded frame and is 0 until one exists;
`currentTime` only advances while decoded media plays; the voice session's
inbound packet-loss readout is null until two datagrams have been parsed,
unsealed with a key that arrived over the WebSocket, and Opus-decoded. P62–P65
use those. **When you write a spec for anything carrying media, ask what in it
would still pass with the transport unplugged** — and if the answer is "all of
it", the spec is about admission and the feature has no coverage.

**The owner's fixed key sorts below almost every random one.** In the camera
mesh the lower key makes the offer, so every two-party spec drove the owner
offering and the other half never ran: a newcomer that sorts first offered to
nobody, on every join, for months, behind green specs (clients#771). A spec
that depends on key order picks it on purpose (`seedWithKeyBelow`).

**A message that arrives before its session exists is the voice-side form of
the silent fallthrough.** The hub pushes the video roster and asks peers for
their voice keys right after `voice_joined`, while the sessions are created
after an IndexedDB read and after the transport opens. Both were dropped on
`ref.current?.`; the keys only when a cached peer answered inside a ~20 ms
window, which is why it showed up as a CI flake on rejoin and never locally.
Anything routed to a session that is created asynchronously waits in a buffer
until it exists. On web the SDK's room listens to the socket from the moment
it sends `voice_join`, so those messages queue in it (no app buffers); the
desktop keeps its own (`earlyKeysRef`, `earlyMessagesRef`, `earlyZonesRef`).

---

## Conventions

- Code comments in **English**, and only when the WHY is non-obvious — a hidden constraint, a workaround, surprising behavior. Don't explain WHAT.
- No comments in GitHub Actions workflow files — explain the choice in the commit message or the docs.
- **Reuse existing CSS classes** in `packages/ui/src/styles.css` before inventing new ones.
- Type-only imports for interfaces. One component per file, keep them small.
- Prefer one fixed home per UI control — avoid context-dependent relocation.
- Any user-visible string goes through i18n; run `npm run check-i18n` from `apps/web` if you touched catalogs.
  Terms that stay English in every locale (Soundboard, Hub, Ban, Push-to-talk…)
  and the one rendering each concept gets per locale are in
  `packages/i18n/GLOSSARY.md`.
- **English is bundled; every other catalogue is a chunk loaded on demand.**
  `initI18n` (async, awaited before the app mounts) `import()`s the chosen
  language, and the Settings pickers go through `setLanguage`, which loads the
  catalogue before switching. Measured with two builds of `apps/web`
  (2026-11-17): the entry chunk drops from 469 KB to 379 KB brotli, and a
  non-English user fetches one ~38 KB brotli chunk. `LANGUAGES` and
  `resolveLanguage` in `@wavvon/i18n` are the one list of languages — add a
  language there (and a loader beside it), not in the apps. Language packs: see
  the docs wiki's `language-packs.md`.
- **Two i18n checks, and they catch different things.** `check-i18n` proves
  three things about the catalogs: every key in `en.json` exists in it/es/de,
  every message parses as ICU, and every translation carries the same
  placeholder names as its English original. It cannot see a string that never
  became a key, which is how ~1,100 hardcoded English strings accumulated in an
  app advertising four locales — every catalog "complete", most of the UI
  English. `check-hardcoded` scans the tracked `.tsx` files instead, against a
  per-file baseline in `packages/i18n/hardcoded-baseline.json`: a file may not
  gain a literal, and the count only ratchets down. Translated a batch? Re-run
  `node packages/i18n/find-hardcoded.mjs --baseline` to bank it.
- **`packages/i18n/context.json` is the translator notes, English only.** Beside
  `en.json`: key -> `{ "note": "where it shows", "placeholders": { "name": "what it
  stands for" } }`, both optional, written by hand from the call sites. The
  translation editor shows `note` under the English source and the placeholder
  note after a "missing placeholder" check. It is loaded lazily by the editor
  only (`loadContext`), never put in a language pack and never translated.
  `check-context` (`apps/web`, CI) fails on a note for a key that is gone from
  `en.json` and on a placeholder note the English does not have; it does not
  ask for a note on every key. Every key with a placeholder or a plural has one;
  add a note when a key is a single word that means different things by place
  (Join, Leave, Ban). Renaming or deleting a key in `en.json` means doing the
  same in `context.json`.
- **Messages are ICU: `{name}`, one brace.** The app initialises i18next with
  i18next-icu, so `{{name}}` — i18next's own interpolation — is a malformed ICU
  argument and renders as its own braces on screen. Two keys shipped that way
  and neither check could see it until the ICU parse landed. Plurals are ICU
  too: `{count, plural, one {# reply} other {# replies}}`, never a
  `=== 1 ? "reply" : "replies"` ternary, which no translator can fix for a
  language with three plural forms.
- Translating a file, the parts no scan-and-replace handles: a local
  `const t = …` silently shadows the translator inside its own callback (and
  TypeScript is happy either way); a second component in the same file needs
  its own `useTranslation()`; `window.confirm("…")` is user-facing text that no
  JSX scan finds by shape; a paragraph wrapped across source lines does not
  match its own string literal; and prose broken around `<strong>`/`<em>` wants
  one key, not fragments a translator cannot reorder.
- Design decisions go in the wiki's `decisions.md` (newest entry at the top). Mark superseded entries; don't delete them.
- Competitor references are allowed — factual, no logos, no disparagement.
