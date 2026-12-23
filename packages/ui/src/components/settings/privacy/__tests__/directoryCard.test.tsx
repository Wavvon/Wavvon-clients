// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../../i18n/i18n";
import { DirectoryCard } from "../DirectoryCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LISTED = {
  format: "wavvon.identity" as const, version: 1 as const, pubkey: "ed25519:" + "aa".repeat(32), name: "Mona",
  tagline: "Plays chess", description: "", kind: "person" as const, tags: ["chess"], languages: ["it"],
  contact: { home_hub: "https://home.example" }, listed_at: 1,
};

describe("the directory card on a device that cannot publish", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("shows the listing read-only with the reason, not hidden", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const refused = () => Promise.reject(new Error("no"));
    await act(async () => {
      createRoot(host).render(
        <I18nextProvider i18n={i18n}>
          <DirectoryCard
            actions={{ load: async () => LISTED, publish: refused, unpublish: refused }}
            homeHub="https://home.example"
            disabledReason="Only the master device"
          />
        </I18nextProvider>,
      );
    });
    expect(host.textContent).toContain("Only the master device");
    const name = host.querySelector(`[aria-label="${i18n.t("findable.name")}"]`) as HTMLInputElement;
    expect(name.value).toBe("Mona");
    expect((name.closest("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
  });
});
