import { slowmodeRetryAfter } from "@wavvon/core";
import i18n, { refusalOf } from "@wavvon/i18n";

/** What wraps a refusal on its way here: a status, "Error:" or "HubApiError:", the SDK's "hub answered 409:". */
const WRAPPER = /^(?:hub answered \d{3}:\s*|\d{3}:\s*|(?:HubApi)?Error:\s*)*/;
const MISSING_PERMISSION = /^Missing permission:\s*([\w.]+)\s*$/;
const CANNOT_GRANT = /^Cannot grant permission '([\w.]+)' you do not hold/;

/** The SDK's DM calls hand over a refusal as a JSON string, quotes included. */
function unquote(message: string): string {
  try {
    const body: unknown = JSON.parse(message);
    return typeof body === "string" ? body : message;
  } catch {
    return message;
  }
}

function unwrap(message: string): string {
  const text = message.replace(WRAPPER, "").trim();
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
      return (body as { error: string }).error;
    }
  } catch {
    // plain text
  }
  return text;
}

/** A hub's refusal in the reader's language, by its fixed code (Wavvon-server#633).
 *  Text that is no refusal the client knows stays as it came, without what
 *  wraps it. */
export function hubErrorText(message: string | null | undefined): string {
  if (!message) return "";
  message = unquote(message);
  const wait = slowmodeRetryAfter(message.replace(WRAPPER, "").trim());
  if (wait !== null) return i18n.t("channel.slowmode_wait", { seconds: wait });
  const text = unwrap(message);
  // A page is a proxy in front of the hub talking, not the hub.
  if (/^<(?:!doctype|html|head|body)\b/i.test(text)) return i18n.t(/\b50[234]\b/.test(message) ? "identity.error.hub_silent" : "errors.hub.no_reason");
  if (!text) return i18n.t("errors.hub.no_reason");
  // The desktop shell's own words for no answer at all.
  if (text === "The hub is not answering") return i18n.t("identity.error.hub_silent");
  const grant = CANNOT_GRANT.exec(text);
  const perm = grant ?? MISSING_PERMISSION.exec(text);
  if (perm) {
    const label = i18n.t(`hub.admin.roles.perm.${perm[1]}`, { defaultValue: perm[1] });
    return i18n.t(grant ? "errors.hub.cannot_grant" : "errors.hub.missing_permission", { permission: label });
  }
  const refusal = refusalOf(text);
  if (!refusal || !i18n.exists(`refusal.${refusal.code}`)) return message.replace(WRAPPER, "");
  return i18n.t(`refusal.${refusal.code}`, Object.fromEntries(refusal.args.map((a, i) => [String(i), a])));
}

/** What a caught error says to the person reading it: a hub's refusal in
 *  their language, anything else as it came. For display only: code that
 *  branches on a refusal reads `e.message` itself. */
export function errorText(e: unknown): string {
  return hubErrorText(e instanceof Error ? e.message : String(e));
}
