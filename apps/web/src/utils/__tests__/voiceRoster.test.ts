import { describe, expect, it } from "vitest";
import type { VoiceParticipant } from "@shared/types";
import { mergeRoster } from "../voiceRoster";

const visitor: VoiceParticipant = { public_key: "v", display_name: "Visitor", visiting_from: "Officina" };
// What a roster update carries: keys only, no name.
const bare = (public_key: string, extra: Record<string, unknown> = {}) => ({ public_key, ...extra }) as unknown as VoiceParticipant;

describe("mergeRoster", () => {
  it("keeps a visitor's name and vouching hub through a roster update", () => {
    const out = mergeRoster([visitor], [bare("v"), bare("m")]);
    expect(out[0]).toMatchObject({ public_key: "v", display_name: "Visitor", visiting_from: "Officina" });
    expect(out[1]).toMatchObject({ public_key: "m" });
    expect(out[1]?.visiting_from).toBeUndefined();
  });

  it("drops who left and takes newer values", () => {
    const out = mergeRoster([visitor], [bare("v", { muted: true })]);
    expect(out).toHaveLength(1);
    expect(out[0]?.muted).toBe(true);
    expect(mergeRoster([visitor], [])).toEqual([]);
  });
});
