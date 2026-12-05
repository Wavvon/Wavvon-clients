// Shared constants for the Wavvon desktop client.
//
// Pure values with no React or runtime dependencies. Anything that
// needs hooks or a render context belongs in a component file.
//
// EMOJI_CATALOG and QUICK_REACTIONS moved to @wavvon/ui (packages/ui/src/emojiCatalog.ts)
// so both apps share one catalog.

// No client-side attachment cap on web: nothing read this constant, and the
// hub is authoritative now that the limit is operator-configurable — its 413
// names the configured size. A hardcoded copy here would go stale the moment
// an operator changed it.

export const RECENT_EMOJI_KEY = "wavvon.recentEmojis";
export const RECENT_EMOJI_MAX = 8;

// Curated row shown above the Activities textarea in edit mode (wishlist:
// "Game icons in Activities", lazy v1) — not a full emoji picker, just quick
// inserts for the common case.
export const GAME_ACTIVITY_EMOJI: string[] = ["🎮", "🕹️", "⚔️", "🏹", "🏎️", "⚽", "🏀", "♟️", "🧩", "🎲", "🎯", "🃏"];

export const MIC_METER_MAX = 0.2;

// Build target. The hub build is what a hub serves from its own origin: one
// hub and its interconnections, no list — no switcher, no add-hub, no
// create-hub, no directory, no home-hub editor (decisions.md, "Two web
// clients: one per hub, one per user"). Set by `vite build --mode hub` via
// .env.hub; anything else is the user build.
//
// Compared against a literal so the bundler folds it: the dropped screens
// leave the bundle, they are not merely hidden. Never turn this into a
// runtime value — a `false` that is only known at runtime ships every screen
// it was meant to remove.
export const MULTI_HUB: boolean = import.meta.env.VITE_BUILD_TARGET !== "hub";

// Where the user build lives — the multi-hub client, hosted next to the
// directory. The hub build points people at it; the user build has no use for
// it. null means the invitation to move is not rendered at all: same rule as
// the directory below, don't ship a dead button.
//
// Only hub URL and invite code ever travel in that link. They are not secrets
// and the user can read them in the address bar. A seed never goes in a URL —
// that handover is a postMessage, see decisions.md 2026-08-25.
// The interim pilot until the final domain exists (decisions.md 2026-11-11).
// Hub images released meanwhile keep this baked in, so that host stays up and
// forwards after the move.
const USER_CLIENT_ORIGIN: string | null = "https://wavvon.pages.dev";

/** null in the user build too, structurally: you are already there. */
export const USER_CLIENT_URL: string | null = MULTI_HUB ? null : USER_CLIENT_ORIGIN;

// Where "Get the desktop app" points: the installers attached to each release.
export const DESKTOP_DOWNLOAD_URL = "https://github.com/Wavvon/Wavvon-clients/releases/latest";

// The public hub directory (discovery-v2.md). null means every surface that
// needs it — browse public hubs, the hub-creation wizard link, the themes
// gallery, the directory listing form in hub admin — is not rendered at all.
// Same rule as USER_CLIENT_URL above: don't ship a dead button.
//
// It was three different hardcoded hostnames across five files
// (discovery.wavvon.io, discovery.wavvon.app, hub-directory.wavvon.io), none
// of which resolves. That is what "the features that don't work because we
// don't have discovery yet" actually was.
//
// Gated through MULTI_HUB rather than read directly, so switching it on
// cannot accidentally light up a directory in the hub build.
const DIRECTORY_URL: string | null = null;

// A dev server may point at a local directory (VITE_DEV_DIRECTORY_URL) to
// exercise those surfaces; a production build never reads it.
const DEV_DIRECTORY_URL: string | null = import.meta.env.DEV ? import.meta.env.VITE_DEV_DIRECTORY_URL || null : null;

export const DISCOVERY_URL: string | null = MULTI_HUB ? DEV_DIRECTORY_URL ?? DIRECTORY_URL : null;

// Small preset palette for role/role-category color pickers. Free hex input
// is offered alongside these for anything more specific.
export const ROLE_ACCENT_COLORS: string[] = [
  "#e74c3c",
  "#e67e22",
  "#f39c12",
  "#27ae60",
  "#16a085",
  "#2980b9",
  "#8e44ad",
  "#e91e63",
  "#7f8c8d",
];

export const EXPIRY_OPTIONS: { label: string; seconds: number | null }[] = [
  { label: "Never", seconds: null },
  { label: "30 minutes", seconds: 30 * 60 },
  { label: "1 hour", seconds: 60 * 60 },
  { label: "6 hours", seconds: 6 * 60 * 60 },
  { label: "1 day", seconds: 24 * 60 * 60 },
  { label: "7 days", seconds: 7 * 24 * 60 * 60 },
];

// Labels come from the catalogs under `settings.skin.base.<id>` and
// `settings.theme.tagline.<id>`. An English label map here is what once kept
// this picker English while every catalog reported full coverage.
export const THEMES: {
  id: "dark" | "light";
  swatches: [string, string, string];
}[] = [
  { id: "dark", swatches: ["#12141a", "#181b23", "#e8b33c"] },
  { id: "light", swatches: ["#f6f6f3", "#fffffe", "#a9741a"] },
];
