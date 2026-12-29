import { describe, expect, it } from "vitest";
import i18n from "@wavvon/i18n";
import { identityErrorText } from "../identityErrorText";

describe("identityErrorText", () => {
  it("says the password may be wrong when a backup does not open", () => {
    expect(identityErrorText("decrypt_failed")).toBe(i18n.t("settings.account.identity_backup.error_decrypt"));
  });
});
