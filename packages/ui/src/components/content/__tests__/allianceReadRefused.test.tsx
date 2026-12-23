// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { useAlliances, type AlliancesReturn } from "../../../hooks/useAlliances";
import { AllianceView } from "../AllianceView";
import { ForumPostList } from "../../forum/ForumPostList";
import { ForumPostDetail } from "../../forum/ForumPostDetail";
import type { ForumActions } from "../../forum/ForumView";
import type { AllianceInfo, AllianceSharedChannel } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REFUSED = new Error("403:alliance_read_not_granted");
const ALLIANCE = { id: "al1", name: "Patto 618" } as AllianceInfo;
const CHANNEL = { channel_id: "c1", channel_name: "hangar-chiuso", hub_name: "Orbita 8" } as AllianceSharedChannel;

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
  await act(async () => { await Promise.resolve(); });
  return { host, done: () => { act(() => root.unmount()); host.remove(); } };
}

describe("an alliance channel the owning hub will not let us read", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  async function select(getChannelMessages: () => Promise<never>) {
    const onError = vi.fn();
    let hook!: AlliancesReturn;
    function Harness() {
      hook = useAlliances({
        listAlliances: async () => [],
        listSharedChannels: async () => [],
        getChannelMessages,
        sendChannelMessage: async () => {},
        onError,
      });
      return null;
    }
    const m = await mount(<Harness />);
    await act(async () => { await hook.selectAllianceChannel(ALLIANCE, CHANNEL); });
    return { get: () => hook, onError, done: m.done };
  }

  it("is a closed channel, not an error banner", async () => {
    const { get, onError, done } = await select(() => Promise.reject(REFUSED));
    expect(get().allianceReadRefused).toBe(true);
    expect(onError).not.toHaveBeenCalled();
    await act(async () => { get().clearSelectedAllianceChannel(); });
    expect(get().allianceReadRefused).toBe(false);
    done();
  });

  it("still reports any other failure as one", async () => {
    const { get, onError, done } = await select(() => Promise.reject(new Error("502:Failed to fetch messages from peer")));
    expect(get().allianceReadRefused).toBe(false);
    expect(onError).toHaveBeenCalledWith("502:Failed to fetch messages from peer");
    done();
  });

  it("says so in place of the empty line, and keeps the composer", async () => {
    const view = (readRefused: boolean) => (
      <AllianceView
        selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto 618", channel: CHANNEL }}
        allianceMessages={[]}
        readRefused={readRefused}
        inputText=""
        knownDisplayNames={new Set()}
        myDisplayName={null}
        onInputTextChange={() => {}}
        onSendAllianceMessage={() => {}}
        onOpenImage={() => {}}
        scrollback={{ ref: { current: null }, onScroll: () => {} }}
      />
    );
    const closed = await mount(view(true));
    expect(closed.host.textContent).toContain(i18n.t("alliance.view.read_not_granted"));
    expect(closed.host.textContent).not.toContain(i18n.t("alliance.view.empty"));
    expect(closed.host.querySelector(".input-area input")).not.toBeNull();
    closed.done();
    const open = await mount(view(false));
    expect(open.host.textContent).toContain(i18n.t("alliance.view.empty"));
    open.done();
  });
});

describe("an alliance forum the owning hub will not let us read", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("shows the post list closed, with no error, and New post still there", async () => {
    const actions = {
      listPosts: () => Promise.reject(new Error("not used")),
      listAlliancePosts: () => Promise.reject(REFUSED),
      listTags: () => Promise.resolve([]),
    } as unknown as ForumActions;
    const m = await mount(
      <ForumPostList channelId="f1" canCreatePost publicKey={null} actions={actions} onOpenPost={() => {}} onNewPost={() => {}} allianceId="al1" users={[]} />,
    );
    expect(m.host.textContent).toContain(i18n.t("forum.errors.read_not_granted"));
    expect(m.host.querySelector(".error-text")).toBeNull();
    expect(m.host.querySelector(".forum-new-post")).not.toBeNull();
    m.done();
  });

  it("keeps a local forum's failure as an error", async () => {
    const actions = {
      listPosts: () => Promise.reject(REFUSED),
      listTags: () => Promise.resolve([]),
    } as unknown as ForumActions;
    const m = await mount(
      <ForumPostList channelId="f1" canCreatePost publicKey={null} actions={actions} onOpenPost={() => {}} onNewPost={() => {}} users={[]} />,
    );
    expect(m.host.querySelector(".error-text")).not.toBeNull();
    m.done();
  });

  it("shows a post closed, with the way back", async () => {
    const onBack = vi.fn();
    const actions = { getAlliancePost: () => Promise.reject(REFUSED) } as unknown as ForumActions;
    const m = await mount(
      <ForumPostDetail postId="p1" channelId="f1" publicKey={null} isAdmin={false} canManagePosts={false} actions={actions} onBack={onBack} allianceId="al1" readOnly users={[]} />,
    );
    expect(m.host.textContent).toContain(i18n.t("forum.errors.read_not_granted"));
    expect(m.host.querySelector(".error-text")).toBeNull();
    act(() => (m.host.querySelector(".forum-detail-nav button") as HTMLButtonElement).click());
    expect(onBack).toHaveBeenCalled();
    m.done();
  });
});

describe("an alliance channel whose owning hub does not answer (Wavvon-clients#1095)", () => {
  beforeAll(async () => { await initI18n("en"); });
  const DOWN = new Error("hub answered 502: The hub that owns this alliance channel did not answer");

  it("marks the channel unreachable instead of reporting an error, in the list too", async () => {
    const onError = vi.fn();
    let hook!: AlliancesReturn;
    function Harness() {
      hook = useAlliances({
        listAlliances: async () => [ALLIANCE],
        listSharedChannels: async () => [CHANNEL],
        getChannelMessages: () => Promise.reject(DOWN),
        sendChannelMessage: async () => {},
        onError,
      });
      return null;
    }
    const m = await mount(<Harness />);
    await act(async () => { await hook.loadAlliances(); });
    await act(async () => { await hook.selectAllianceChannel(ALLIANCE, CHANNEL); });
    expect(onError).not.toHaveBeenCalled();
    expect(hook.selectedAllianceChannel?.channel.unreachable).toBe(true);
    expect(hook.allianceChannels.al1[0].unreachable).toBe(true);
    m.done();
  });

  it("a refused send marks it too, and still says why", async () => {
    const onError = vi.fn();
    let hook!: AlliancesReturn;
    function Harness() {
      hook = useAlliances({
        listAlliances: async () => [ALLIANCE],
        listSharedChannels: async () => [CHANNEL],
        getChannelMessages: async () => [],
        sendChannelMessage: () => Promise.reject(DOWN),
        onError,
      });
      return null;
    }
    const m = await mount(<Harness />);
    await act(async () => { await hook.loadAlliances(); });
    await act(async () => { await hook.selectAllianceChannel(ALLIANCE, CHANNEL); });
    let ok = true;
    await act(async () => { ok = await hook.sendAllianceMessage("hello"); });
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalled();
    expect(hook.selectedAllianceChannel?.channel.unreachable).toBe(true);
    m.done();
  });

  it("the mark goes when the owner answers the list again", async () => {
    vi.useFakeTimers();
    try {
      let down = true;
      let hook!: AlliancesReturn;
      function Harness() {
        hook = useAlliances({
          listAlliances: async () => [ALLIANCE],
          listSharedChannels: async () => [{ ...CHANNEL, unreachable: down }],
          getChannelMessages: () => (down ? Promise.reject(DOWN) : Promise.resolve([])),
          sendChannelMessage: async () => {},
          onError: () => {},
        });
        return null;
      }
      const m = await mount(<Harness />);
      await act(async () => { await hook.loadAlliances(); });
      await act(async () => { await hook.selectAllianceChannel(ALLIANCE, CHANNEL); });
      expect(hook.selectedAllianceChannel?.channel.unreachable).toBe(true);
      down = false;
      await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
      expect(hook.allianceChannels.al1[0].unreachable).toBe(false);
      expect(hook.selectedAllianceChannel?.channel.unreachable).toBe(false);
      m.done();
    } finally {
      vi.useRealTimers();
    }
  });

  it("with the owner down, stickers, files, voice and polls show disabled with that reason", async () => {
    const m = await mount(
      <AllianceView
        selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto 618", channel: { ...CHANNEL, unreachable: true } }}
        allianceMessages={[]}
        inputText=""
        knownDisplayNames={new Set()}
        myDisplayName={null}
        onInputTextChange={() => {}}
        onSendAllianceMessage={() => {}}
        onOpenImage={() => {}}
        scrollback={{ ref: { current: null }, onScroll: () => {} }}
      />,
    );
    const disabled = [...m.host.querySelectorAll("button[disabled]")].map((b) => b.getAttribute("title") ?? "");
    expect(disabled.some((t) => t.includes("Orbita 8"))).toBe(true);
    m.done();
  });

  it("a file a failed send put back stays listed while the owner is down", async () => {
    const pending = new File(["x"], "plan.pdf");
    const files = { files: [{ order: 0, file: pending, objectUrl: "", asFile: true }], add: () => {}, remove: () => {}, toggleAsFile: () => {}, take: () => { throw new Error("not here"); } };
    const m = await mount(
      <AllianceView
        selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto 618", channel: { ...CHANNEL, unreachable: true } }}
        allianceMessages={[]}
        inputText=""
        knownDisplayNames={new Set()}
        myDisplayName={null}
        onInputTextChange={() => {}}
        onSendAllianceMessage={() => {}}
        onOpenImage={() => {}}
        scrollback={{ ref: { current: null }, onScroll: () => {} }}
        files={files}
      />,
    );
    expect(m.host.textContent).toContain("plan.pdf");
    expect(m.host.querySelector("input[type=file]")).toBeNull();
    m.done();
  });

  it("the view says so and the composer cannot send", async () => {
    const m = await mount(
      <AllianceView
        selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto 618", channel: { ...CHANNEL, unreachable: true } }}
        allianceMessages={[]}
        inputText="hello"
        knownDisplayNames={new Set()}
        myDisplayName={null}
        onInputTextChange={() => {}}
        onSendAllianceMessage={() => {}}
        onOpenImage={() => {}}
        scrollback={{ ref: { current: null }, onScroll: () => {} }}
      />,
    );
    expect(m.host.querySelector(".alliance-unreachable-note")?.textContent).toContain("Orbita 8");
    expect((m.host.querySelector(".composer-send") as HTMLButtonElement).disabled).toBe(true);
    m.done();
  });
});
