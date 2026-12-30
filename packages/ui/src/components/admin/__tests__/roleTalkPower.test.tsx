// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { RoleInfo } from "../../../types";
import { RolePage, clampTalkPower, MAX_TALK_POWER } from "../RolePage";
import { effectiveDraft } from "../roleDraft";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const role = { id: "r1", name: "Speakers", priority: 5, permissions: [], talk_power: 50 } as unknown as RoleInfo;

async function talkPowerInput(talkPower: boolean): Promise<{ input: HTMLInputElement; text: string; done: () => void }> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RolePage role={role} tab="appearance" onTab={() => {}} memberCount={0} showAppearance talkPower={talkPower} onDraft={() => {}} permissionIds={[]} catalogue={[]} />
      </I18nextProvider>,
    );
  });
  const input = host.querySelector('input[aria-label="Talk power"]') as HTMLInputElement;
  return { input, text: host.textContent ?? "", done: () => { act(() => root.unmount()); host.remove(); } };
}

describe("a role's talk power", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("is edited on a hub with roles.talkpower", async () => {
    const { input, text, done } = await talkPowerInput(true);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe("50");
    expect(input.max).toBe(String(MAX_TALK_POWER));
    expect(text).toContain("A member speaks in a voice channel when one of their roles has at least the channel's minimum.");
    done();
  });

  it("is shown disabled with the reason elsewhere", async () => {
    const { input, text, done } = await talkPowerInput(false);
    expect(input.disabled).toBe(true);
    expect(text).toContain("This hub does not give roles a talk power yet.");
    done();
  });

  it("is kept within the hub's bounds", () => {
    expect(clampTalkPower("-3")).toBe(0);
    expect(clampTalkPower("")).toBe(0);
    expect(clampTalkPower("12.7")).toBe(12);
    expect(clampTalkPower("5000000")).toBe(MAX_TALK_POWER);
  });

  it("is sent only when it changed", () => {
    expect(effectiveDraft(role, { talk_power: 50 })).toEqual({});
    expect(effectiveDraft(role, { talk_power: 70 })).toEqual({ talk_power: 70 });
    expect(effectiveDraft({ ...role, talk_power: undefined } as RoleInfo, { talk_power: 0 })).toEqual({});
  });
});
