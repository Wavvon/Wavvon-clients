import { describe, expect, it } from "vitest";
import type { IdentityKeyFile } from "@wavvon/sdk";
import { newerKeys } from "../store";

const file = (records: string[], over: Partial<IdentityKeyFile> = {}) =>
  ({ subkey_seed_hex: "s", control: records.map((signature) => ({ signature })), ...over }) as unknown as IdentityKeyFile;

describe("two tabs writing one key file", () => {
  it("a tab that has not heard of the change keeps the new controller key, and writes its own blob key", () => {
    const stored = file(["a", "b"], { controller_seed_hex: "new" });
    const out = newerKeys(stored, file(["a"], { controller_seed_hex: "old", blob_key_hex: "blob" }));
    expect(out).toEqual({ ...stored, blob_key_hex: "blob" });
  });

  it("a key another tab is putting into the chain stays until the chain moves", () => {
    const stored = file(["a"], { controller_seed_hex: "old", candidate_seed_hex: "next" });
    expect(newerKeys(stored, file(["a"], { controller_seed_hex: "old" })).candidate_seed_hex).toBe("next");
    expect(newerKeys(stored, file(["a", "b"], { controller_seed_hex: "next" })).candidate_seed_hex).toBeUndefined();
  });

  it("a recovery that replaced a longer branch, and a device linked again, are written as they are", () => {
    const recovered = file(["a", "r"]);
    expect(newerKeys(file(["a", "b", "c"], { controller_seed_hex: "x" }), recovered)).toEqual(recovered);
    const linked = file(["a"], { subkey_seed_hex: "t" });
    expect(newerKeys(file(["a", "b"]), linked)).toEqual(linked);
  });
});
