// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingFiles, type PendingFilesState, type TakenFiles } from "../usePendingFiles";
import { useDmDrafts } from "../useDmDrafts";
import { takeText } from "../../utils/unsentText";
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
    expect(takeText("a", "first")("second")).toBe("first second");
    expect(takeText("b", "first")("")).toBe("first");
    expect(takeText("c", "")("second")).toBe("second");
  });

  it.each([[0, 1], [1, 0]])("puts refused texts back in the order they were sent (refused %i then %i)", (a, b) => {
    const box = `order-${a}`;
    const sends = [takeText(box, "one"), takeText(box, "two")];
    const held = sends[a]("typing");
    expect(sends[b](held)).toBe("one two typing");
  });

  it("does not repeat a refused text that was sent again", () => {
    takeText("again", "one")("");
    const resent = takeText("again", "one");
    const later = takeText("again", "two");
    expect(later("")).toBe("two");
    expect(resent("two")).toBe("one two");
  });

  it.each(["Ciaone a tutti", "Ciao a tutti"])("leaves %j whole after an earlier refused text was sent", (typed) => {
    const box = `sent-${typed}`;
    expect(takeText(box, "Ciao")("Marco")).toBe("Ciao Marco");
    takeText(box, "Ciao Marco");
    expect(takeText(box, "domani?")(typed)).toBe(`domani? ${typed}`);
  });

  it("does not take a longer word for the refused text", () => {
    const one = takeText("word", "Ciao");
    const two = takeText("word", "domani?");
    one("Marco");
    expect(two("Ciaone a tutti")).toBe("domani? Ciaone a tutti");
  });

  it("does not split a refused text the reader has gone on writing", () => {
    const one = takeText("continued", "one");
    const two = takeText("continued", "two");
    expect(one("")).toBe("one");
    expect(two("one more")).toBe("one more two");
  });

  it("puts the files of refused sends back in the order they were picked", () => {
    let state!: PendingFilesState;
    const Probe = () => { state = usePendingFiles("a"); return null; };
    act(() => root.render(<Probe />));
    const taken: TakenFiles[] = [];
    for (const name of ["1.txt", "2.txt"]) {
      act(() => state.add(fileList(name)));
      act(() => { taken.push(state.take()); });
    }
    act(() => taken[0].putBack());
    act(() => taken[1].putBack());
    expect(state.files.map((f) => f.file.name)).toEqual(["1.txt", "2.txt"]);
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
