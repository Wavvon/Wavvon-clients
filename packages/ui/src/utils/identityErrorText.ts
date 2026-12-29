import i18n from "@wavvon/i18n";
import { hubErrorText } from "./hubErrorText";

const RUST_NO_HOME_HUB = /^Choose a home hub first:/;

// The refusals the identity layer raises when it cannot reach a home hub, in
// the reader's language. Web throws the SDK's error classes; the desktop shell
// answers with string codes, or the Rust SDK's own wording. Anything else goes through hubErrorText.
export function identityErrorText(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  const message = e instanceof Error ? e.message : String(e);
  if (name === "NoHomeHubError" || message === "no_home_hub" || RUST_NO_HOME_HUB.test(message)) return i18n.t("identity.needs_home_hub");
  if (name === "NotOnHomeHubError" || message === "not_on_home_hub") return i18n.t("identity.error.not_on_home_hub");
  const join = /^join_first:(.+)$/.exec(message);
  if (join) return i18n.t("identity.error.join_first", { hubs: join[1] });
  if (/^no home hub took the /.test(message)) return i18n.t("identity.error.no_hub_accepted");
  if (/this identity has no recovery policy/.test(message)) return i18n.t("identity.error.no_usable_guardians");
  if (/no hub served the identity's control chain/.test(message)) return i18n.t("identity.error.identity_not_found");
  if (/this phrase is not a guardian in the policy/.test(message)) return i18n.t("identity.error.not_this_phrase");
  if (/mnemonic|invalid checksum|unknown word/i.test(message)) return i18n.t("identity.error.bad_phrase");
  if (/candidate was made against another head|the control chain moved meanwhile|did not take the (new record|transfer)/.test(message)) return i18n.t("identity.error.changed_meanwhile");
  if (/^decrypt_failed\b/.test(message)) return i18n.t("settings.account.identity_backup.error_decrypt");
  if (/hub unreachable/.test(message)) return i18n.t("identity.error.hub_silent");
  return hubErrorText(message);
}
