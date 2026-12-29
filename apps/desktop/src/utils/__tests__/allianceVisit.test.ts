import { afterEach, beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
import { forgetVisits, openVisit } from "../allianceVisit";

const yes = async () => true;
const calls = (name: string) => invoke.mock.calls.filter(([c]) => c === name).length;

beforeEach(() => {
  vi.useFakeTimers();
  invoke.mockReset().mockImplementation(async (c: string) => (c === "open_visit" ? "visit:room" : undefined));
});
afterEach(() => { forgetVisits(); vi.useRealTimers(); });

it("one session per room, closed after the last to leave it", async () => {
  const voice = await openVisit("a", "room", yes);
  const watching = await openVisit("a", "room", yes);
  expect(calls("open_visit")).toBe(1);
  voice!.release();
  voice!.release();
  vi.advanceTimersByTime(5_000);
  expect(calls("close_visit")).toBe(0);
  watching!.release();
  vi.advanceTimersByTime(5_000);
  expect(calls("close_visit")).toBe(1);
});

it("a room left and joined again keeps its session", async () => {
  (await openVisit("a", "room", yes))!.release();
  await openVisit("a", "room", yes);
  vi.advanceTimersByTime(5_000);
  expect(calls("open_visit")).toBe(1);
  expect(calls("close_visit")).toBe(0);
});

it("asks before anything reaches the other hub, and only for the first", async () => {
  expect(await openVisit("a", "room", async () => false)).toBeNull();
  expect(calls("open_visit")).toBe(0);
  await openVisit("a", "room", yes);
  const again = vi.fn(yes);
  await openVisit("a", "room", again);
  expect(again).not.toHaveBeenCalled();
});

it("one that failed to open is tried from the start next time", async () => {
  invoke.mockRejectedValueOnce("down");
  await expect(openVisit("a", "room", yes)).rejects.toBe("down");
  expect(await openVisit("a", "room", yes)).toMatchObject({ linkId: "visit:room" });
  expect(calls("open_visit")).toBe(2);
});
