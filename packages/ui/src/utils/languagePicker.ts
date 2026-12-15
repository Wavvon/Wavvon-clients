export const MAX_SPOKEN_LANGUAGES = 5;

const BASE = (
  "af am ar as az be bg bn bs ca cs cy da de el en eo es et eu fa fi fil fo fr fy ga gd gl gu ha he hi hr hu hy id ig is it ja jv ka kk km kn ko ku ky la lb lo lt lv mg mi mk ml mn mr ms mt my nb ne nl nn no oc or pa pl ps pt qu ro ru rw sa sd si sk sl so sq sr sv sw ta te tg th ti tk tl tr tt ug uk ur uz vi wo xh yi yo zu"
).split(" ");

const VARIANTS = [
  "en-US", "en-GB", "en-AU", "en-CA", "es-419", "es-ES", "es-MX", "es-AR", "fr-CA", "fr-CH", "fr-BE",
  "pt-BR", "pt-PT", "de-AT", "de-CH", "it-CH", "nl-BE", "zh-Hans", "zh-Hant", "zh-CN", "zh-TW", "zh-HK",
  "sr-Latn", "ar-EG", "ar-SA", "fa-AF", "ms-MY", "sv-FI",
];

export const LANGUAGE_CODES: readonly string[] = [...BASE, "zh", ...VARIANTS];

export interface LanguageOption {
  code: string;
  name: string;
  englishName: string;
  haystack: string[];
}

export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const cache = new Map<string, LanguageOption[]>();

/** Every listed code that `Intl.DisplayNames` can name, in the viewer's language. */
export function languageOptions(uiLanguage: string): LanguageOption[] {
  const hit = cache.get(uiLanguage);
  if (hit) return hit;
  const options: LanguageOption[] = [];
  try {
    const local = new Intl.DisplayNames([uiLanguage], { type: "language" });
    const english = new Intl.DisplayNames(["en"], { type: "language" });
    for (const code of LANGUAGE_CODES) {
      const name = local.of(code);
      const englishName = english.of(code);
      if (!name || !englishName || name === code || englishName === code) continue;
      options.push({ code, name, englishName, haystack: [fold(name), fold(englishName), fold(code)] });
    }
  } catch {
    // Intl.DisplayNames missing or rejecting the locale: no suggestions.
  }
  options.sort((a, b) => a.name.localeCompare(b.name, uiLanguage));
  cache.set(uiLanguage, options);
  return options;
}

/** Suggestions for a query: names that start with it first, then names that contain it. */
export function matchLanguages(query: string, options: LanguageOption[], chosen: readonly string[], limit = 8): LanguageOption[] {
  const q = fold(query);
  if (!q) return [];
  const taken = new Set(chosen.map((c) => c.toLowerCase()));
  const starts: LanguageOption[] = [];
  const contains: LanguageOption[] = [];
  for (const o of options) {
    if (taken.has(o.code.toLowerCase())) continue;
    if (o.haystack.some((h) => h.startsWith(q))) starts.push(o);
    else if (o.haystack.some((h) => h.includes(q))) contains.push(o);
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Adds a code unless it is a duplicate or the limit is reached. */
export function addLanguage(chosen: readonly string[], code: string, max = MAX_SPOKEN_LANGUAGES): string[] {
  if (chosen.length >= max || chosen.some((c) => c.toLowerCase() === code.toLowerCase())) return [...chosen];
  return [...chosen, code];
}
