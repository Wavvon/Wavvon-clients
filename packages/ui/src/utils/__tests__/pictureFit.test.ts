import { describe, expect, it } from "vitest";
import { AUTO_FIT, MAX_ZOOM, clampView, minZoom, placePicture } from "../pictureFit";

const frame = { width: 100, height: 100 };
const wide = { width: 400, height: 200 };

describe("a picture in its frame", () => {
  it("fills it, cut from the centre, until someone moves it", () => {
    expect(placePicture(AUTO_FIT, wide, frame)).toEqual({ width: 200, height: 100, left: -50, top: 0 });
  });

  it("leaves no gap while it is larger than the frame", () => {
    expect(clampView({ zoom: 1, x: 3, y: 3 }, wide, frame)).toEqual({ zoom: 1, x: 0.5, y: 0 });
    expect(placePicture(clampView({ zoom: 1, x: -3, y: 0 }, wide, frame), wide, frame).left).toBe(-100);
  });

  it("stays whole inside the frame when it is smaller", () => {
    const at = placePicture(clampView({ zoom: 0.25, x: 9, y: -9 }, wide, frame), wide, frame);
    expect(at).toEqual({ width: 50, height: 25, left: 50, top: 0 });
  });

  it("shrinks to half of the whole picture and no further", () => {
    expect(minZoom(wide, frame)).toBe(0.25);
    expect(clampView({ zoom: 0.01, x: 0, y: 0 }, wide, frame).zoom).toBe(0.25);
    expect(clampView({ zoom: 99, x: 0, y: 0 }, wide, frame).zoom).toBe(MAX_ZOOM);
  });
});
