import { describe, it, expect } from "vitest";
import { mentionsAnyRole, roleAt } from "../roleMentions";

// The same cases as the hub's `mentioned_roles_match_whole_names_longest_first`.
const ROLES = ["Staff", "Tournament Staff", "Tournament", "  "];
const first = (s: string) => {
  const i = s.indexOf("@");
  return i === -1 ? null : roleAt(s, i, ROLES);
};

describe("roleMentions", () => {
  it("matches whole names, longest first, case-insensitive", () => {
    expect(first("@Tournament Staff, help")).toBe("Tournament Staff");
    expect(first("@tournament tonight")).toBe("Tournament");
    expect(first("@Staffing and")).toBeNull();
    expect(first("@staff.")).toBe("Staff");
    expect(first("@Staff-room")).toBeNull();
    expect(first("trailing @")).toBeNull();
    expect(first("@Èquipe")).toBeNull();
  });

  it("finds a mention anywhere in the text", () => {
    expect(mentionsAnyRole("@Staffing and @staff.", ROLES)).toBe(true);
    expect(mentionsAnyRole("no at sign, Staff", ROLES)).toBe(false);
    expect(mentionsAnyRole("@Staff", [])).toBe(false);
  });
});
