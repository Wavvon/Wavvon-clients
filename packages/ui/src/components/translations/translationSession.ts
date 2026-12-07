import type { LangManifest } from "../../languages/langPack";

/** What the editor opens on: a pack to edit, or the start of a new one. */
export interface TranslationSeed {
  /** The stored pack being edited; null for a new one or one fetched from a hub. */
  id: string | null;
  manifest: LangManifest;
}

export type TranslationSession = { kind: "new" } | { kind: "edit"; seed: TranslationSeed };
