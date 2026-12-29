// The English message for each refusal code: its template as ICU, `{}` holes
// numbered in order ({0}, {1}...), apostrophes doubled so ICU reads them as
// text, and literal braces quoted. A refusal the hub words as a bare code
// (`pack_full`) has no English to copy: its message is written by hand, and
// the template only stands in until it is.
const BARE_CODE = /^[a-z0-9_]+$/;

export function icuOf(template) {
  let n = 0;
  return template
    .split("{}")
    .map((part) => part.replace(/'/g, "''").replace(/([{}#])/g, "'$1'"))
    .reduce((acc, part, i) => (i === 0 ? part : `${acc}{${n++}}${part}`), "");
}

export function isBareCode(template) {
  return BARE_CODE.test(template);
}

/** The `refusal.<code>` keys, keeping a hand-written message for a bare code. */
export function englishCatalogue(entries, current = {}) {
  return Object.fromEntries(
    entries.map((e) => {
      const key = `refusal.${e.code}`;
      return [key, isBareCode(e.template) && current[key] ? current[key] : icuOf(e.template)];
    }),
  );
}
