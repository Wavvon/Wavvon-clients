// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { IdentityStatus } from "../../../identityTypes";
import { IdentityRecoveryPage } from "../IdentityRecoveryPage";
import type { RecoverySetupActions } from "../RecoverySetupWizard";
import { hasRecoveryDraft, setRecoveryDraft } from "../recoveryDraft";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HUB = "https://a.example";
const status = (identityId: string) => ({
  identityId, isMaster: true, deviceLabel: "Laptop", masterLabel: "Laptop", homeHubs: [HUB],
  policy: null, reviewPending: false, recoveries: [], notices: [], approvals: [],
}) as IdentityStatus;
/** Offers the admin guardian, the one that takes a single click. */
const actions = () => ({
  dropTotps: () => {},
  adminHubs: async () => [{ url: HUB, text: null }],
  adminGuardian: async () => "f1",
  review: async () => ({ refusal: null, samePlace: [], hubAlone: "a.example", locks: false }),
}) as unknown as RecoverySetupActions;

let root: Root;
async function open(id = "me", using = actions()) {
  document.body.innerHTML = "";
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<I18nextProvider i18n={i18n}><IdentityRecoveryPage status={status(id)} joined={[{ url: HUB, name: "A" }]} actions={using} /></I18nextProvider>));
  return host;
}
async function click(text: RegExp) {
  const b = [...document.querySelectorAll("button")].find((x) => text.test(x.textContent ?? "") && !x.disabled);
  if (!b) throw new Error(`no button ${text}: ${document.body.textContent}`);
  await act(async () => b.click());
}
async function addAdmin() {
  await click(/^Set up recovery/);
  await click(/hub admin/i);
  await click(/^Choose$/);
}

describe("a recovery setup left unsigned (Wavvon-clients#1236)", () => {
  beforeAll(async () => { await initI18n("en"); });
  afterEach(async () => { await act(async () => root.unmount()); setRecoveryDraft("me", null); });

  it("is found again with its guardians, and says it is not saved", async () => {
    await open();
    expect(hasRecoveryDraft()).toBe(false);
    await addAdmin();
    expect(document.querySelectorAll(".recovery-guardian-list li")).toHaveLength(1);
    expect(document.body.textContent).toContain("press \"Sign and save\" to finish");
    await act(async () => root.unmount());
    expect(hasRecoveryDraft()).toBe(true);
    await open();
    expect(document.querySelectorAll(".recovery-guardian-list li")).toHaveLength(1);
  });

  it("is not another identity's", async () => {
    await open();
    await addAdmin();
    await act(async () => root.unmount());
    await open("someone else");
    expect(document.querySelector(".recovery-wizard")).toBeNull();
  });

  it("goes only once Cancel is confirmed", async () => {
    await open();
    await addAdmin();
    await click(/^Cancel$/);
    expect(hasRecoveryDraft()).toBe(true);
    await click(/^Discard$/);
    expect(hasRecoveryDraft()).toBe(false);
    expect(document.querySelector(".recovery-wizard")).toBeNull();
  });

  it("leaves nothing behind when nothing was chosen", async () => {
    await open();
    await click(/^Set up recovery/);
    await act(async () => root.unmount());
    expect(hasRecoveryDraft()).toBe(false);
  });

  it("keeps a guardian that is being added, and forgets it once cancelled", async () => {
    let made = 0;
    const using = () => ({ ...actions(), newPhrase: async () => ({ factorId: `p${++made}`, words: Array.from({ length: 24 }, (_, i) => `w${made}-${i}`) }) }) as RecoverySetupActions;
    await open("me", using());
    await click(/^Set up recovery/);
    await click(/^Recovery phrase/);
    const words = document.querySelector(".recovery-phrase-words")!.textContent;
    expect(hasRecoveryDraft()).toBe(true);
    await act(async () => root.unmount());
    await open("me", using());
    expect(document.querySelector(".recovery-phrase-words")!.textContent).toBe(words);
    expect(made).toBe(1);
    await act(async () => document.querySelector<HTMLButtonElement>(".recovery-enrol .st-actions button")!.click());
    expect(document.querySelector(".recovery-phrase-words")).toBeNull();
    await click(/^Recovery phrase/);
    expect(document.querySelector(".recovery-phrase-words")!.textContent).not.toBe(words);
  });

  it("takes back the authenticators it does not keep", async () => {
    const dropped: string[][] = [];
    const using = {
      ...actions(),
      enrolTotp: async () => ({ factorId: "t1", otpauthUri: "otpauth://totp/x", secret: "ABC" }),
      dropTotps: (kept: string[]) => void dropped.push(kept),
    } as RecoverySetupActions;
    await open("me", using);
    await click(/^Set up recovery/);
    dropped.length = 0;
    await click(/^Authenticator app/);
    expect(dropped).toEqual([]);
    await act(async () => document.querySelector<HTMLButtonElement>(".recovery-enrol .st-actions button")!.click());
    expect(dropped).toEqual([[]]);
    await click(/hub admin/i);
    await click(/^Choose$/);
    expect(dropped.at(-1)).toEqual(["f1"]);
    await click(/^Cancel$/);
    await click(/^Discard$/);
    expect(dropped.at(-1)).toEqual([]);
  });
});
