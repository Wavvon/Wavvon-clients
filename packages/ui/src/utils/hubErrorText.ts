import i18n from "@wavvon/i18n";

const MISSING_PERMISSION = /^(?:\d{3}:\s*)?(?:Error:\s*)?Missing permission:\s*([\w.]+)\s*$/;
const KNOWN: [RegExp, string][] = [
  [/^(?:\d{3}:\s*)?(?:Error:\s*)?Invalid invite code\s*$/, "errors.hub.invalid_invite"],
  [/^(?:\d{3}:\s*)?(?:Error:\s*)?Rate limit exceeded\s*$/, "errors.hub.rate_limited"],
];

/** A refusal the hub words in English, in the reader's language. Anything the
 *  hub says that is not one of these few stays as it came. */
export function hubErrorText(message: string): string {
  const perm = MISSING_PERMISSION.exec(message);
  if (perm) {
    const label = i18n.t(`hub.admin.roles.perm.${perm[1]}`, { defaultValue: perm[1] });
    return i18n.t("errors.hub.missing_permission", { permission: label });
  }
  const known = KNOWN.find(([re]) => re.test(message));
  return known ? i18n.t(known[1]) : message;
}
