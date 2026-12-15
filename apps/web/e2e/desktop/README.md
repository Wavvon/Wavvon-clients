# Web ↔ desktop e2e

These specs drive **two different clients at once**: the web client in a
Playwright browser and the real desktop app in its own window.

They live here rather than under `apps/desktop/` because half of each test is
the web client, and this is where Playwright and the live-hub helpers already
are. They are a separate Playwright project (`desktop`), never part of
`test:e2e` or `test:e2e:live`. CI runs them in their own workflow,
`.github/workflows/e2e-desktop.yml`, on a Windows runner: WebView2 is the only
Tauri webview that speaks CDP. People install the desktop app (unsigned) and use
it, so it is held to the same bar as the web client even though web is the
delivery target.

## Why this harness exists

A DM envelope and a subkey cert are pinned by cross-language test vectors:
`packages/core` in TypeScript and `src-tauri/src/identity.rs` in Rust assert the
same bytes. A vector proves the two agree about a value they both already hold.
It cannot prove that what one client *sent* is what the other can *read* —
that path runs through the ratchet, the hub outbox, and each client's own key
handling.

Both of those are also the kind of thing that fails **quietly**. A paired
device whose master derives differently than the cert it was handed names does
not error; it just never decrypts anything. That is why the July 2026 DM bugs
passed every unit suite and were caught only by driving the real apps.

## How it works

WebView2 is Chromium, so the app speaks CDP when it is started with
`--remote-debugging-port`. `helpers/desktopApp.ts` sets
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, spawns `npm run dev` in
`apps/desktop`, waits for the port, and hands back the app's own page through
`chromium.connectOverCDP`.

It also sets `WAVVON_DESKTOP_HOME` to a throwaway directory. Without it the
harness drives the developer's real install: their accounts, their DM ratchet
state, their home hub list, their voice settings. Every path the shell writes
goes through `accounts::wavvon_dir()`, which reads that variable; until #779,
`voice.json`, `profile.json` and the whisper lists did not, and a local run
wrote into the real `~/.wavvon`.

## Running them

You need the same live hub the `live` project uses — see
[../live/README.md](../live/README.md) for the launch recipe — and a desktop
toolchain that can build the Tauri shell.

```powershell
$env:WAVVON_E2E_HUB_URL='http://localhost:3010'
npm run test:e2e:desktop
```

The first run compiles the Rust shell, so the CDP wait is five minutes by
default. A build failure surfaces as the child's output rather than as a
timeout.

`WAVVON_DESKTOP_CDP_PORT` moves the debug port (default 9333) if something else
is already on it.

## What it has found

The harness paid for itself before it was green, and again when it reached CI.

- **First run (2026-09).** A DM sent from desktop never reached the hub; web
  and desktop could not read each other's pairing codes; desktop had no way to
  set a display name while onboarding. All three are fixed, and D01, D02/D03
  and D05 are their specs.
- **Going to CI (2026-12, #779).** Three specs had drifted behind the settings
  redesign and failed on selectors. Rewriting D02 for the current UI found that
  pairing from "Add another account" wrote the paired identity *over* the
  account in use instead of beside it (#780). D09 and D10 cover the two desktop
  fixes of the same week: the pins modal following pin events (#775) and a
  queued event move landing during a join (#773).
- **First voice runs (2026-12).** Desktop voice had never run in CI. Getting
  there found that the desktop showed no error at all inside a hub, and that
  its audio streams refused any device whose format is not f32 (#783). The
  runner needs a virtual sound card and microphone consent for desktop apps,
  both set in the workflow. With voice up, D10 found the desktop prompting
  instead of following a queued event move, a push landing between sending
  the join and the hub's answer (#784). D06 only trailed the UI: a live is
  opened from its chip (#785).
- **The webview has a profile of its own.** `WAVVON_DESKTOP_HOME` covers the
  shell's files, not the webview's storage, which lived in the shared
  WebView2 profile under `%LOCALAPPDATA%\com.wavvon.desktop`. A presence of
  "invisible" saved there by an earlier session made every test desktop
  invisible, so no observer saw its voice joins (#788). The harness now sets
  `WEBVIEW2_USER_DATA_FOLDER` under the throwaway home.

## Known limits

- **One app per spec file.** Each file launches its own instance in
  `beforeAll`; two files cannot share the debug port, which is why the project
  runs with `--workers=1`.
- **The window is real.** It takes focus when it opens, and a screen locker or
  a machine going to sleep mid-run will fail the spec.
