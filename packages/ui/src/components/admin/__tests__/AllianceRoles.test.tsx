// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { AllianceRolesBlock, type AllianceRolesDraft } from "../AllianceRolesBlock";
import type { AllianceRoleActions } from "../allianceRoleActions";
import { ChannelPermissionsTab, type ChannelPermissionsTabActions } from "../../channels/ChannelPermissionsTab";
import type { AllianceRole, ChannelPermissionsResponse } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROLES: AllianceRole[] = [
  { id: "alleati-a1", name: "Alleati", colour: null, builtin: true, holders_here: 0, holders_total: 0 },
  { id: "r-pilota", name: "Pilota", colour: "#5b8def", builtin: false, holders_here: 18, holders_total: 41 },
  { id: "r-istr", name: "Istruttore", colour: "#6fae7f", builtin: false, holders_here: 3, holders_total: 7 },
];

const none = () => Promise.reject(new Error("not used"));

function roleActions(over: Partial<AllianceRoleActions> = {}): AllianceRoleActions {
  return {
    list: () => Promise.resolve(ROLES),
    create: none,
    update: none,
    remove: none,
    holders: () => Promise.resolve([]),
    addHolder: none,
    removeHolder: none,
    ...over,
  };
}

function draft(over: Partial<AllianceRolesDraft> = {}): AllianceRolesDraft {
  return { edits: {}, setEdit: vi.fn(), added: [], setAdded: vi.fn(), version: 0, onLoaded: vi.fn(), ...over };
}

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
  return {
    host,
    done: () => { act(() => root.unmount()); host.remove(); },
  };
}

const button = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;

describe("Ruoli dell'alleanza", () => {
  beforeAll(async () => {
    await initI18n("it");
  });

  it("draws Alleati first, then each role with its counts, as the drawing does", async () => {
    const { host, done } = await mount(
      <AllianceRolesBlock allianceId="a1" actions={roleActions()} shared={[]} draft={draft()} />,
    );
    const text = host.textContent ?? "";
    expect(text).toContain("Ruoli dell’alleanza");
    expect(text).toContain("AlleatiChiunque arrivi da un hub dell’alleanzail ruolo di base: lo hanno tutti, non si assegnaPermessi ›");
    expect(text).toContain("Pilotada voi 18 membri · in tutta l’alleanza 41Modifica");
    expect(text).toContain("Istruttoreda voi 3 membri · in tutta l’alleanza 7Modifica");
    expect(text.indexOf("Alleati")).toBeLessThan(text.indexOf("Pilota"));
    expect(button(host, "+ Nuovo ruolo dell’alleanza")).toBeTruthy();
    expect(text).toContain(
      "I nomi valgono per tutta l’alleanza. I ruoli li date ai vostri membri, in Membri; cosa possono fare nei vostri canali lo decidete nei permessi di ogni canale condiviso.",
    );
    done();
  });

  it("keeps a rename in the draft instead of sending it", async () => {
    const update = vi.fn(none);
    const d = draft();
    const { host, done } = await mount(
      <AllianceRolesBlock allianceId="a1" actions={roleActions({ update })} shared={[]} draft={d} />,
    );
    await act(async () => { button(host, "Modifica").click(); });
    const input = host.querySelector("input[type=text]") as HTMLInputElement;
    expect(input.value).toBe("Pilota");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Pilota anziano");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(d.setEdit).toHaveBeenCalledWith("r-pilota", { name: "Pilota anziano" });
    expect(update).not.toHaveBeenCalled();
    done();
  });

  it("says what Alleati may do in each shared channel", async () => {
    const perms: ChannelPermissionsResponse = {
      channel_id: "c1",
      roles: [],
      alliance_roles: [{
        alliance_id: "a1", alliance_name: "Ali Unite", builtin: true,
        role_id: "alleati-a1", role_name: "Alleati",
        overwrites: { allow: ["voice.join"], deny: [] }, inherited: [], effective: ["voice.join"],
      }],
    };
    const { host, done } = await mount(
      <AllianceRolesBlock
        allianceId="a1"
        actions={roleActions({ channelPermissions: () => Promise.resolve(perms) })}
        shared={[{ id: "c1", name: "voce-volo" }]}
        draft={draft()}
      />,
    );
    await act(async () => { button(host, "Permessi ›").click(); });
    expect(host.textContent).toContain("voce-volo · ");
    expect(host.textContent).not.toContain("non è stato possibile leggerlo");
    done();
  });
});

describe("a shared channel's permissions", () => {
  beforeAll(async () => {
    await initI18n("it");
  });

  it("lists the alliance's roles after the hub's and offers them no ban", async () => {
    const view = (role_id: string, role_name: string) => ({
      role_id, role_name, overwrites: { allow: [], deny: [] }, inherited: [], effective: [],
    });
    const actions: ChannelPermissionsTabActions = {
      getChannelPermissions: () => Promise.resolve({
        channel_id: "c1",
        roles: [view("builtin-everyone", "everyone")],
        alliance_roles: [
          { ...view("alleati-a1", "Alleati"), alliance_id: "a1", alliance_name: "Ali Unite", builtin: true },
          { ...view("r-pilota", "Pilota"), alliance_id: "a1", alliance_name: "Ali Unite", builtin: false },
        ],
      }),
      setChannelRolePermissions: none,
      clearChannelRolePermissions: none,
      listRoles: () => Promise.resolve([]),
      listPermissionCatalogue: () => Promise.resolve([
        { id: "voice.join", scope: "hub_and_channel", group: "voice" },
        { id: "moderation.ban.permanent", scope: "hub_and_channel", group: "moderation" },
      ]),
    };
    const { host, done } = await mount(<ChannelPermissionsTab channelId="c1" actions={actions} myMaxPriority={100} />);
    const list = host.querySelector(".roles-list")?.textContent ?? "";
    expect(list).toBe("everyoneAlleanza «Ali Unite»AlleatiPilota");
    // The section is collapsed; its count says how many permissions it offers.
    expect(host.querySelector(".roles-panel")?.textContent).toContain("0 su 2");

    await act(async () => { button(host, "Pilota").click(); });
    const panel = host.querySelector(".roles-panel")?.textContent ?? "";
    expect(panel).toContain("0 su 1");
    expect(panel).toContain("Si possono dare solo i permessi del canale.");
    done();
  });
});
