import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchAllPages } from "../commands/paged";
import { HubApiError } from "../http";

afterEach(() => vi.restoreAllMocks());

const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}` }));
const base = {
  capabilities: ["c"],
  capability: "c",
  cursorOf: (r: { id: string }) => r.id,
  label: "list",
};

describe("fetchAllPages", () => {
  it("walks pages with the previous page's last row as the cursor", async () => {
    const seen: (string | null)[] = [];
    const out = await fetchAllPages({
      ...base,
      pageSize: 2,
      maxPages: 10,
      fetchPage: async (p) => {
        seen.push(p ? `${p.get("limit")}/${p.get("cursor")}` : null);
        return p?.get("cursor") === "r1" ? rows(2, 1) : rows(0, 2);
      },
    });
    expect(out.map((r) => r.id)).toEqual(["r0", "r1", "r2"]);
    expect(seen).toEqual(["2/null", "2/r1"]);
  });

  it("returns what it gathered, and says so, when the page cap stops it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let n = 0;
    const out = await fetchAllPages({
      ...base,
      pageSize: 2,
      maxPages: 3,
      fetchPage: async () => rows((n += 2), 2),
    });
    expect(out).toHaveLength(6);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("3 pages"));
  });

  it("never turns a failed page into a shorter list", async () => {
    let n = 0;
    await expect(
      fetchAllPages({
        ...base,
        pageSize: 2,
        maxPages: 10,
        fetchPage: async () => {
          if (++n === 2) throw new HubApiError(503, "down");
          return rows(0, 2);
        },
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it("asks a hub that lacks the capability once, without paging parameters", async () => {
    const fetchPage = vi.fn(async () => rows(0, 700));
    const out = await fetchAllPages({ ...base, capabilities: [], pageSize: 500, maxPages: 40, fetchPage });
    expect(out).toHaveLength(700);
    expect(fetchPage).toHaveBeenCalledOnce();
    expect(fetchPage).toHaveBeenCalledWith(null);
  });
});
