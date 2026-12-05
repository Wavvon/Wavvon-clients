// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { OutgoingWebhooksSection, type OutgoingWebhookActions } from "../OutgoingWebhooksSection";
import type { MessageDisclosure } from "../../../utils/messageDisclosure";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const none = () => Promise.reject(new Error("not used"));
const actions = (disclosures: MessageDisclosure[] | null): OutgoingWebhookActions => ({
  list: () => Promise.resolve([]),
  create: none,
  update: none,
  remove: none,
  getSubscriptions: none,
  setSubscriptions: none,
  rotateSecret: none,
  enable: none,
  listDeliveries: none,
  disclosures: () => Promise.resolve(disclosures),
});

async function noteFor(disclosures: MessageDisclosure[] | null): Promise<string> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <OutgoingWebhooksSection channels={[]} actions={actions(disclosures)} />
      </I18nextProvider>,
    );
  });
  // The section is a collapsed SettingRow: open it to read the body.
  await act(async () => {
    (host.querySelector("button") as HTMLButtonElement | null)?.click();
  });
  const text = host.textContent ?? "";
  act(() => root.unmount());
  host.remove();
  return text;
}

describe("the Integrations note", () => {
  beforeAll(async () => {
    await initI18n("it");
  });

  it("quotes the hub card's line", async () => {
    const text = await noteFor([{ host: "bot.orbita9.example", channels: ["meteo"], privateChannels: 0, allChannels: false }]);
    expect(text).toContain(
      "Se un webhook riceve il testo dei messaggi, la scheda dell’hub lo dice a tutti: «I messaggi di #meteo vengono inviati a bot.orbita9.example».",
    );
  });

  it("still explains the line when nothing leaves yet", async () => {
    const text = await noteFor([]);
    expect(text).toContain("Se un webhook riceve il testo dei messaggi, la scheda dell’hub lo dice a tutti.");
  });

  it("says nothing on a hub without the capability", async () => {
    expect(await noteFor(null)).not.toContain("Se un webhook riceve il testo dei messaggi");
  });
});
