// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingFiles, type PendingFilesState, type TakenFiles } from "../usePendingFiles";
import { useDmDrafts } from "../useDmDrafts";
import { unsentText } from "../../utils/unsentText";
import { useAlliances, type AllianceDeps, type AlliancesReturn } from "../useAlliances";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  root = createRoot(document.createElement("div"));
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
});
afterEach(() => act(() => root.unmount()));

const fileList = (name: string) => [new File(["x"], name)] as unknown as FileList;

describe("what waits in a message box", () => {
  it("keeps both a refused text and what was written meanwhile", () => {
    expect(unsentText("first", "second")).toBe("first\nsecond");
    expect(unsentText("first", "")).toBe("first");
    expect(unsentText("", "second")).toBe("second");
  });

  it("keeps a picked file in its own channel, and puts a failed send back where it was", () => {
    let state!: PendingFilesState;
    const Probe = ({ id }: { id: string }) => { state = usePendingFiles(id); return null; };
    act(() => root.render(<Probe id="a" />));
    act(() => state.add(fileList("a.txt")));
    const sentFromA = state;
    act(() => root.render(<Probe id="b" />));
    expect(state.files).toEqual([]);
    act(() => state.add(fileList("b.txt")));
    let taken!: TakenFiles;
    act(() => { taken = sentFromA.take(); });
    act(() => root.render(<Probe id="a" />));
    expect(state.files).toEqual([]);
    act(() => root.render(<Probe id="b" />));
    act(() => taken.putBack());
    expect(state.files.map((f) => f.file.name)).toEqual(["b.txt"]);
    act(() => root.render(<Probe id="a" />));
    expect(state.files.map((f) => f.file.name)).toEqual(["a.txt"]);
  });

  it("keeps the text of a direct message in its own conversation", () => {
    let drafts!: ReturnType<typeof useDmDrafts>;
    const Probe = ({ id }: { id: string }) => { drafts = useDmDrafts(id, 1000, () => {}); return null; };
    act(() => root.render(<Probe id="anna" />));
    act(() => drafts.setText("secret"));
    act(() => root.render(<Probe id="bruno" />));
    expect(drafts.draft.text).toBe("");
    act(() => root.render(<Probe id="anna" />));
    expect(drafts.draft.text).toBe("secret");
  });
});

describe("useAlliances", () => {
  it("drops the history of a channel left before it arrived", async () => {
    const answers: Record<string, (m: unknown[]) => void> = {};
    const deps = {
      getChannelMessages: (_a: string, channel: string) => new Promise((r) => { answers[channel] = r; }),
      onError: () => {},
    } as unknown as AllianceDeps;
    let state!: AlliancesReturn;
    const Probe = () => { state = useAlliances(deps); return null; };
    act(() => root.render(<Probe />));
    const open = (id: string) =>
      void state.selectAllianceChannel({ id: "x", name: "X" } as never, { channel_id: id } as never);
    act(() => open("one"));
    act(() => open("two"));
    await act(async () => answers.two([{ id: "m2" }]));
    await act(async () => answers.one([{ id: "m1" }]));
    expect(state.allianceMessages.map((m) => m.id)).toEqual(["m2"]);
  });
});
