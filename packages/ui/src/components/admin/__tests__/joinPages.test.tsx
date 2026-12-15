// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { RequestsPage } from "../RequestsPage";
import { EntryBaseRules, type EntryBaseRulesActions } from "../EntryBaseRules";
import { JoinFormBox } from "../JoinFormBox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
  return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}

const buttonWith = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement | undefined;

function typeInto(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Richieste", () => {
  beforeAll(async () => {
    await initI18n("it");
  });

  const pending = [
    { public_key: "a".repeat(64), display_name: "marco_r", first_seen_at: 1, has_application: true },
    { public_key: "b".repeat(64), display_name: "pilota_nuovo", first_seen_at: 2, has_application: false },
  ];
  const render = (rejectAny: boolean, onReject = vi.fn(() => Promise.resolve())) =>
    mount(
      <RequestsPage
        pending={pending}
        onApprove={() => {}}
        onReject={onReject}
        rejectAny={rejectAny}
        loadApplication={() => Promise.resolve({ response_id: "r", pubkey: "a", display_name: null, submitted_at: 1, answers: [{ question_id: "q", prompt: "Simulatore?", choice_label: "MSFS", text_answer: null }] })}
        names={{ known: new Map() }}
      />,
    );

  it("shows the answers as «question» answer, and says when there is no questionnaire", async () => {
    const { host, unmount } = await render(true);
    expect(host.textContent).toContain("«Simulatore?» MSFS");
    expect(host.textContent).toContain("nessun questionario");
    unmount();
  });

  it("offers Rifiuta to a joiner without an application only on a hub with admission.rejectany", async () => {
    const without = await render(false);
    const rejects = [...without.host.querySelectorAll("button")].filter((b) => b.textContent === "Rifiuta");
    expect(rejects.map((b) => b.disabled)).toEqual([false, true]);
    expect(without.host.textContent).toContain("Questo hub rifiuta solo chi ha compilato la candidatura.");
    without.unmount();

    const withAny = await render(true);
    expect([...withAny.host.querySelectorAll("button")].filter((b) => b.textContent === "Rifiuta").map((b) => b.disabled)).toEqual([false, false]);
    withAny.unmount();
  });

  it("asks for an optional reason before rejecting", async () => {
    const onReject = vi.fn(() => Promise.resolve());
    const { host, unmount } = await render(true, onReject);
    await act(async () => { [...host.querySelectorAll("button")].filter((b) => b.textContent === "Rifiuta")[1].click(); });
    const reason = host.querySelector(".jn-reject input") as HTMLInputElement;
    expect(reason).not.toBeNull();
    await act(async () => { typeInto(reason, "Troppo presto"); });
    await act(async () => { (host.querySelector(".jn-reject .danger") as HTMLButtonElement).click(); });
    expect(onReject).toHaveBeenCalledWith("b".repeat(64), "Troppo presto");
    unmount();
  });
});

describe("Chi può entrare: the waiting-room text", () => {
  const actions: EntryBaseRulesActions = {
    setLobbySettings: () => Promise.resolve(),
    setChallengeSettings: () => Promise.resolve(),
    getLobbyWelcome: () => Promise.resolve({ welcome_md: "Ciao!" }),
    getEntrySettings: () => Promise.resolve({ lobby_enabled: true, challenge_mode: "click", challenge_difficulty: "easy" }),
  };

  it("previews the text as typed, verbatim, under the room title and hub name", async () => {
    const { host, unmount } = await mount(
      <EntryBaseRules actions={actions} hubName="Orbita 9" requireApproval={false} approvalByApplication={false} onRequireApprovalChange={() => {}} minSecurityLevel={0} onMinSecurityLevelChange={() => {}} />,
    );
    const area = host.querySelector("textarea") as HTMLTextAreaElement;
    expect(area.value).toBe("Ciao!");
    await act(async () => { typeInto(area, "Riga uno\n**non markdown**"); });
    const box = host.querySelector(".jn-preview-box") as HTMLElement;
    expect(box.textContent).toContain("Sala d’attesa");
    expect(box.textContent).toContain("Benvenuto in Orbita 9.");
    expect(box.querySelector("pre")?.textContent).toBe("Riga uno\n**non markdown**");
    unmount();
  });

  it("keeps the text field on screen but disabled while the waiting room is off", async () => {
    const off: EntryBaseRulesActions = { ...actions, getEntrySettings: () => Promise.resolve({ lobby_enabled: false }) };
    const { host, unmount } = await mount(
      <EntryBaseRules actions={off} hubName="Orbita 9" requireApproval={false} approvalByApplication={false} onRequireApprovalChange={() => {}} minSecurityLevel={0} onMinSecurityLevelChange={() => {}} />,
    );
    expect((host.querySelector("textarea") as HTMLTextAreaElement).disabled).toBe(true);
    unmount();
  });

  it("keeps the controls disabled until the hub's values arrive, so they cannot overwrite an edit", async () => {
    let answer: (s: { challenge_mode: "click" }) => void = () => {};
    const slow: EntryBaseRulesActions = { ...actions, getEntrySettings: () => new Promise((r) => { answer = r; }) };
    const { host, unmount } = await mount(
      <EntryBaseRules actions={slow} hubName="Orbita 9" requireApproval={false} approvalByApplication={false} onRequireApprovalChange={() => {}} minSecurityLevel={0} onMinSecurityLevelChange={() => {}} />,
    );
    const mode = host.querySelector(".jn-spam select") as HTMLSelectElement;
    expect(mode.disabled).toBe(true);
    expect((host.querySelector("textarea") as HTMLTextAreaElement).disabled).toBe(true);
    await act(async () => answer({ challenge_mode: "click" }));
    expect(mode.disabled).toBe(false);
    expect(mode.value).toBe("click");
    unmount();
  });
});

describe("Questionario", () => {
  const form = {
    id: "s",
    enabled: true,
    questions: [{
      id: "q1", prompt: "Quale simulatore usi?", kind: "multi" as const, required: false, display_order: 0,
      choices: [{ id: "c1", label: "MSFS", display_order: 0, role_ids: ["r1"] }, { id: "c2", label: "DCS", display_order: 1, role_ids: [] }],
    }],
  };
  const actions = {
    getSurveyAdmin: () => Promise.resolve(form),
    setSurveyAdmin: () => Promise.resolve(),
    loadAssignableRoles: () => Promise.resolve([{ id: "r1", name: "MSFS" }]),
  };

  it("summarises a survey question with the role each choice gives", async () => {
    const { host, unmount } = await mount(
      <JoinFormBox actions={actions} purpose="onboarding" extendedKinds toggleTitle="t" toggleHint="h" kinds={["text", "choice", "multi"]} />,
    );
    await act(async () => {});
    expect(host.textContent).toContain("scelte multiple · MSFS → ruolo MSFS, DCS");
    expect(buttonWith(host, "Modifica")).toBeDefined();
    unmount();
  });

  it("gives no role on the application", async () => {
    const { host, unmount } = await mount(
      <JoinFormBox actions={actions} purpose="application" extendedKinds toggleTitle="t" toggleHint="h" kinds={["text"]} />,
    );
    await act(async () => {});
    expect(host.textContent).toContain("scelte multiple · MSFS, DCS");
    expect(host.textContent).not.toContain("ruolo");
    unmount();
  });

  it("shows the box disabled, with the reason, when the hub cannot do it", async () => {
    const { host, unmount } = await mount(
      <JoinFormBox actions={undefined} unavailable="Questo hub non supporta" purpose="application" extendedKinds toggleTitle="t" toggleHint="h" kinds={["text", "choice"]} />,
    );
    expect(host.textContent).toContain("Questo hub non supporta");
    expect((host.querySelector("input[role=switch]") as HTMLInputElement).disabled).toBe(true);
    expect([...host.querySelectorAll(".jn-add button")].every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    unmount();
  });
});
