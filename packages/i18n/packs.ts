import IntlMessageFormat from 'intl-messageformat';
import en from './en.json';

// Language packs (docs wiki language-packs.md §2): a pack can change every
// word of the interface, so the client filters what it takes from one,
// whatever the source (a file, the directory, a hub).

// Strings a pack never replaces: the recovery phrase, backups, key
// confirmation, device pairing, identity handover and security warnings.
// They always come from the official catalogue of the chosen language
// (English when there is none). Grows with the catalogues.
export const LOCKED_KEY_PREFIXES = [
  'identity_backup.',
  'identity_setup.backup.',
  'identity_setup.generated.',
  'identity_setup.pair.',
  'identity_setup.recover.',
  'settings.identity_backup',
  'settings.account.identity_backup.',
  'settings.account.full_archive.',
  'settings.account.restore.',
  'settings.account.devices.',
  'settings.devices.pairing',
  'settings.pairing.',
  'settings.security.',
  'recovery.',
  'handover.',
  'dm.encryption_warning',
  'dm.key_changed',
  'dm.own_message_other_device',
  'attachment.download_warning',
  'webhooks.secret_warning',
  'webhooks.regen_warning',
];

export function isLockedKey(key: string): boolean {
  return LOCKED_KEY_PREFIXES.some((p) => key.startsWith(p));
}

type IcuElement = { type: number; value?: unknown; children?: IcuElement[]; options?: Record<string, { value: IcuElement[] }> };

// ICU node types of intl-messageformat: 2 number, 6 plural take a count;
// 8 is a tag, whose children are a message of their own.
const NUMBER = 2;
const PLURAL = 6;
const TAG = 8;

interface Found {
  names: Set<string>;
  tags: Set<string>;
  counts: Set<string>;
}

function collectArgs(elements: IcuElement[], into: Found) {
  for (const el of elements) {
    if (el.type === 0 || el.type === 7) continue; // literal, `#`
    if (typeof el.value === 'string') {
      into.names.add(el.value);
      if (el.type === TAG) into.tags.add(el.value);
      if (el.type === NUMBER || el.type === PLURAL) into.counts.add(el.value);
    }
    for (const option of Object.values(el.options ?? {})) collectArgs(option.value, into);
    if (el.children) collectArgs(el.children, into); // tag children
  }
}

function parseArgs(message: string, locale: string): Found | null {
  const found: Found = { names: new Set(), tags: new Set(), counts: new Set() };
  try {
    collectArgs(new IntlMessageFormat(message, locale).getAst() as IcuElement[], found);
  } catch {
    return null;
  }
  return found;
}

/** The argument and tag names of an ICU message, sorted and joined; null when
 *  it does not parse. From the parsed message, not a regex: inside
 *  `{count, plural, one {# reply}}` the branch bodies are messages, and a
 *  regex reads their first word as an argument name. */
export function argNames(message: string, locale: string): string | null {
  const found = parseArgs(message, locale);
  return found && [...found.names].sort().join(',');
}

const english = en as Record<string, string>;

/** The official English catalogue, the source text of every translation. */
export const ENGLISH: Readonly<Record<string, string>> = english;

/** The keys a pack may translate: every English key that is not metadata
 *  (`_dir`) and not locked. */
export const TRANSLATABLE_KEYS = Object.keys(english).filter((k) => !k.startsWith('_') && !isLockedKey(k));

/** What the translation editor says about one value: the sanitizer's own rule,
 *  broken down. `valid` is exactly "the loader keeps it". */
export interface TranslationCheck {
  /** The value parses as ICU. */
  parses: boolean;
  /** Arguments the English has and the value lacks. */
  missing: string[];
  /** Arguments the value has and the English does not. */
  unknown: string[];
  valid: boolean;
}

export function checkTranslation(key: string, value: string, locale: string): TranslationCheck {
  const source = parseArgs(english[key] ?? '', 'en')?.names ?? new Set<string>();
  const found = parseArgs(value, locale);
  if (!found) return { parses: false, missing: [], unknown: [], valid: false };
  const missing = [...source].filter((n) => !found.names.has(n)).sort();
  const unknown = [...found.names].filter((n) => !source.has(n)).sort();
  // argNames is the rule the loader and check-i18n apply; missing and unknown only name what differs.
  const valid = argNames(value, locale) === argNames(english[key] ?? '', 'en');
  return { parses: true, missing, unknown, valid };
}

/** What the client takes from a pack: known, unlocked keys whose value parses
 *  as ICU with exactly the English arguments. Everything else falls back. */
export function sanitizePackStrings(strings: Record<string, string>, locale: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of TRANSLATABLE_KEYS) {
    const value = strings[key];
    if (typeof value !== 'string') continue;
    if (checkTranslation(key, value, locale).valid) out[key] = value;
  }
  return out;
}

const SAMPLE_TEXT: Record<string, string> = {
  channel: 'Hangar',
  hub: 'Orbita 9',
  name: 'Marco',
  user: 'Marco',
  username: 'Marco',
  role: 'Moderatori',
};

export interface SampleRender {
  /** The test value of each English argument that is not a tag, in name order. */
  values: { name: string; value: string }[];
  text: string;
}

/** The value rendered with test values, as the client would show it. A name
 *  only the translation has stays literal, so a wrong placeholder is visible. */
export function sampleRender(key: string, value: string, locale: string): SampleRender | null {
  const source = parseArgs(english[key] ?? '', 'en');
  const found = parseArgs(value, locale);
  if (!source || !found) return null;
  const args: Record<string, unknown> = {};
  const shown: { name: string; value: string }[] = [];
  for (const name of [...source.names].sort()) {
    if (source.tags.has(name)) continue;
    const sample = source.counts.has(name) ? 3 : (SAMPLE_TEXT[name] ?? 'Test');
    args[name] = sample;
    shown.push({ name, value: String(sample) });
  }
  for (const name of found.tags) args[name] = (chunks: unknown) => [chunks].flat().join('');
  for (const name of found.names) if (!(name in args)) args[name] = `{${name}}`;
  try {
    return { values: shown, text: [new IntlMessageFormat(value, locale).format(args)].flat().join('') };
  } catch {
    return null;
  }
}

/** Share of the translatable keys a sanitized pack carries, 0 to 1. */
export function packCoverage(sanitized: Record<string, string>): number {
  return Object.keys(sanitized).length / TRANSLATABLE_KEYS.length;
}
