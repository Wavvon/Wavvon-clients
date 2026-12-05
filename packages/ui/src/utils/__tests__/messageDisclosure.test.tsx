import React from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n, setLanguage } from "../../../../i18n/i18n";
import { disclosureChannels, disclosureText, readDisclosures, type MessageDisclosure } from "../messageDisclosure";
import { MessageDisclosureLine } from "../../components/MessageDisclosureLine";

(globalThis as { React?: typeof React }).React = React;

const CAP = ["webhooks.disclosure"];
const one = (d: Partial<MessageDisclosure>): MessageDisclosure => ({
  host: "bot.orbita9.example",
  channels: [],
  privateChannels: 0,
  allChannels: false,
  ...d,
});

describe("readDisclosures", () => {
  it("is null on a hub without the capability, even if the field is there", () => {
    expect(readDisclosures(null)).toBeNull();
    expect(readDisclosures({ capabilities: [], message_disclosures: [{ host: "x.example", channels: [] }] })).toBeNull();
  });

  it("is empty when the hub advertises it and nothing leaves", () => {
    expect(readDisclosures({ capabilities: CAP })).toEqual([]);
  });

  it("reads names, the private count and hub scope, and drops entries that say nothing", () => {
    expect(
      readDisclosures({
        capabilities: CAP,
        message_disclosures: [
          { host: "bot.example", channels: [{ id: "1", name: "meteo" }], private_channels: 2 },
          { host: "all.example", channels: [], all_channels: true },
          { host: "empty.example", channels: [] },
          { host: "", channels: [{ id: "2", name: "x" }] },
        ],
      }),
    ).toEqual([
      { host: "bot.example", channels: ["meteo"], privateChannels: 2, allChannels: false },
      { host: "all.example", channels: [], privateChannels: 0, allChannels: true },
    ]);
  });
});

describe("the disclosure line", () => {
  beforeAll(async () => {
    await initI18n("it");
  });

  const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

  it("says the design's line in Italian", async () => {
    await setLanguage("it");
    expect(disclosureText(one({ channels: ["meteo"] }), t, "it")).toBe(
      "I messaggi di #meteo vengono inviati a bot.orbita9.example",
    );
  });

  it("lists channels, then counts private ones without naming them", async () => {
    await setLanguage("it");
    expect(disclosureChannels(one({ channels: ["meteo", "news"], privateChannels: 1 }), t, "it")).toBe(
      "#meteo, #news e 1 canale privato",
    );
    expect(disclosureChannels(one({ privateChannels: 3 }), t, "it")).toBe("3 canali privati");
    await setLanguage("en");
    expect(disclosureText(one({ channels: ["meteo"], privateChannels: 2 }), t, "en")).toBe(
      "Messages in #meteo and 2 private channels are sent to bot.orbita9.example",
    );
  });

  it("says every channel for a hub-scope subscription, whatever else is listed", async () => {
    await setLanguage("en");
    expect(disclosureText(one({ allChannels: true, channels: ["meteo"], privateChannels: 1 }), t, "en")).toBe(
      "Messages in every channel are sent to bot.orbita9.example",
    );
  });

  it("renders the host as code on the card", async () => {
    await setLanguage("en");
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <MessageDisclosureLine disclosure={one({ channels: ["meteo"] })} />
      </I18nextProvider>,
    );
    expect(html).toContain("Messages in #meteo are sent to <code class=\"hubcard-disclosure-host\">bot.orbita9.example</code>");
  });
});
