import { argNames } from './packs';
import type { ContextCatalogue } from './context';

/** What is wrong with a context catalogue against the English one: a note for a key that is gone, an empty entry, or a placeholder note for a name the English does not have. */
export function contextProblems(context: ContextCatalogue, english: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const [key, entry] of Object.entries(context)) {
    if (!(key in english) || key.startsWith('_')) {
      problems.push(`"${key}" is not a key of en.json any more`);
      continue;
    }
    if (!entry.note && !entry.placeholders) problems.push(`"${key}" has neither a note nor placeholder notes`);
    const names = new Set((argNames(english[key], 'en') ?? '').split(',').filter(Boolean));
    for (const name of Object.keys(entry.placeholders ?? {})) {
      if (!names.has(name)) problems.push(`"${key}" describes {${name}}, which the English "${english[key]}" does not have`);
    }
  }
  return problems;
}
