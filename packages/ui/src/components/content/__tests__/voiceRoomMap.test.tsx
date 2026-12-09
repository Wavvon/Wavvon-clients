// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { VoiceRoomMap, arrivalSpot, type VoiceRoomMapInfo } from "../VoiceRoomMap";
import type { VoiceParticipant } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const PEOPLE = [{ public_key: ME, display_name: "Me" }] as VoiceParticipant[];

function info(over: Partial<VoiceRoomMapInfo> = {}): VoiceRoomMapInfo {
  return {
    zone: { zoneId: "z1", positions: {} },
    canManage: true,
    onEnable: () => {},
    onDisable: () => {},
    onMove: vi.fn(),
    ...over,
  };
}

let cleanup: (() => void) | null = null;
afterEach(() => { cleanup?.(); cleanup = null; });

async function mount(room: VoiceRoomMapInfo) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <VoiceRoomMap room={room} participants={PEOPLE} avatars={new Map()} publicKey={ME} />
      </I18nextProvider>,
    );
  });
  cleanup = () => { act(() => root.unmount()); host.remove(); };
  const map = host.querySelector(".voice-room-map") as HTMLDivElement;
  map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
  return map;
}

function pointer(el: HTMLElement, type: string, x: number, y: number) {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }));
}

describe("the voice room map", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("spreads arrivals around the centre, the same spot for the same key", () => {
    const [x, y] = arrivalSpot(ME);
    expect(Math.hypot(x - 50, y - 50)).toBeGreaterThan(15);
    expect(Math.hypot(x - 50, y - 50)).toBeLessThan(21);
    expect(arrivalSpot(ME)).toEqual([x, y]);
    expect(arrivalSpot("0000" + ME.slice(4))).not.toEqual([x, y]);
  });

  it("places someone with no position yet at their arrival spot, once", async () => {
    const room = info();
    await mount(room);
    expect(room.onMove).toHaveBeenCalledTimes(1);
    expect(room.onMove).toHaveBeenCalledWith(arrivalSpot(ME));
  });

  it("does not place someone a mini-app is moving", async () => {
    const room = info({ movedBy: "Board" });
    await mount(room);
    expect(room.onMove).not.toHaveBeenCalled();
  });

  it("follows the pointer while dragging and stops on release", async () => {
    const room = info({ zone: { zoneId: "z1", positions: { [ME]: [50, 50] } } });
    const map = await mount(room);
    act(() => {
      pointer(map, "pointerdown", 20, 20);
      pointer(map, "pointermove", 40, 40);
      pointer(map, "pointermove", 60, 60);
      pointer(map, "pointerup", 60, 60);
      pointer(map, "pointermove", 180, 180);
    });
    expect((room.onMove as ReturnType<typeof vi.fn>).mock.calls).toEqual([[[10, 10]], [[20, 20]], [[30, 30]]]);
  });
});
