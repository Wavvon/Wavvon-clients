// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { RecoverIdentityFlow, type RecoverActions, type RecoveryAttemptView } from "../RecoverIdentityFlow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

const attempt = (over: Partial<RecoveryAttemptView> = {}): RecoveryAttemptView => ({
  identityId: "ab".repeat(32),
  fingerprint: "aa:bb",
  runningHub: "https://home.example",
  state: "open",
  threshold: 2,
  factors: [{ factorId: "p", kind: "phrase", proven: false }, { factorId: "t", kind: "totp", proven: false }],
  waitEndsAt: null,
  vouched: false,
  ...over,
});

async function show(first: RecoveryAttemptView, other: RecoveryAttemptView | null) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const actions = { otherGuardians: async () => other } as RecoverActions;
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RecoverIdentityFlow actions={actions} attempt={first} defaultDeviceLabel="Test" onBack={() => {}} onDone={() => {}} />
      </I18nextProvider>,
    );
  });
  const button = () => [...host.querySelectorAll("button")].find((b) => b.textContent === i18n.t("recover.status.other_guardians"));
  return { host, button, done: () => root.unmount() };
}

describe("a recovery that shows someone else's guardians", () => {
  it("starts over from the previous ones", async () => {
    const r = await show(attempt(), attempt({ fingerprint: "cc:dd", threshold: 3 }));
    await act(async () => r.button()!.click());
    expect(r.host.textContent).toContain("cc:dd");
    r.done();
  });

  it("says when there are no others", async () => {
    const r = await show(attempt(), null);
    await act(async () => r.button()!.click());
    expect(r.host.textContent).toContain(i18n.t("recover.status.no_other_guardians"));
    expect(r.button()!.disabled).toBe(true);
    r.done();
  });

  it("offers nothing while what was proven is not known", async () => {
    const r = await show(attempt({ unknown: true }), attempt());
    expect(r.button()).toBeUndefined();
    expect(r.host.textContent).toContain(i18n.t("recover.status.unknown_start_over"));
    expect(r.host.textContent).not.toContain("0 of 2");
    r.done();
  });

  it("names no date before enough guardians are proven", async () => {
    const r = await show(attempt({ waitEndsAt: 1_900_000_000, final: true }), null);
    expect(r.host.textContent).not.toContain("moves to this device");
    r.done();
  });

  it("does not speak of a cancel nobody can make any more", async () => {
    const r = await show(attempt({ waitEndsAt: 1_900_000_000, final: true, threshold: 0 }), null);
    expect(r.host.textContent).toContain("Nobody can cancel it any more");
    expect(r.host.textContent).not.toContain("unless your master device cancels");
    r.done();
  });

  it("still offers them with some guardians proven, and says they are proven again", async () => {
    const r = await show(attempt({ factors: [{ factorId: "p", kind: "phrase", proven: true }, { factorId: "t", kind: "totp", proven: false }] }), null);
    expect(r.button()).toBeDefined();
    expect(r.host.textContent).toContain(i18n.t("recover.status.other_guardians_again"));
    r.done();
  });

  it("offers nothing once enough guardians are proven", async () => {
    const r = await show(attempt({ threshold: 1, factors: [{ factorId: "p", kind: "phrase", proven: true }] }), null);
    expect(r.button()).toBeUndefined();
    r.done();
  });
});
