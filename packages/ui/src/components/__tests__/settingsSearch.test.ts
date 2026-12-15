import { describe, it, expect } from "vitest";
import { searchSettings } from "../settings/settingsSearch";

const groups = [
  { id: "hub", label: "Hub", items: [
    { id: "behaviour", label: "Comportamento", keywords: ["Fuso orario dell'hub", "Colore dei nomi"] },
  ] },
  { id: "content", label: "Contenuti", items: [
    { id: "limits", label: "Limiti dei messaggi", keywords: ["Dimensione allegati per messaggio"] },
    { id: "attachments", label: "Allegati" },
  ] },
];

describe("searchSettings", () => {
  it("finds an entry by a row inside it, across groups", () => {
    expect(searchSettings(groups, "fuso")).toEqual([
      { id: "behaviour", label: "Comportamento", groupLabel: "Hub" },
    ]);
  });

  it("ranks a name match above a keyword match", () => {
    expect(searchSettings(groups, "allegati").map((h) => h.id)).toEqual(["attachments", "limits"]);
  });

  it("ignores accents and case, and needs every word", () => {
    expect(searchSettings(groups, "LIMITI messaggi").map((h) => h.id)).toEqual(["limits"]);
    expect(searchSettings(groups, "limiti voce")).toEqual([]);
    expect(searchSettings([{ id: "g", label: "G", items: [{ id: "a", label: "Identità" }] }], "identita")).toHaveLength(1);
  });

  it("returns nothing for an empty query", () => {
    expect(searchSettings(groups, "   ")).toEqual([]);
  });
});
