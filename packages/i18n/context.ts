/** A hand-written English note for one key, shown to translators only. */
export interface KeyContext {
  /** Where the string shows up and what it does. */
  note?: string;
  /** What each placeholder stands for, by name. */
  placeholders?: Record<string, string>;
}

export type ContextCatalogue = Readonly<Record<string, KeyContext>>;

/** The translator notes, loaded on demand: only the editor reads them, and they never ship inside a language pack. */
export async function loadContext(): Promise<ContextCatalogue> {
  return (await import('./context.json')).default as ContextCatalogue;
}
