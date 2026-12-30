/** How a picture sits in its frame: `zoom` 1 fills the frame, `x` and `y` are
 *  how far its centre is from the frame's, in frame widths and heights. */
export interface PictureView {
  zoom: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export const AUTO_FIT: PictureView = { zoom: 1, x: 0, y: 0 };
export const MAX_ZOOM = 5;

/** The size of the picture at this zoom, in frame pixels. */
function drawn(picture: Size, frame: Size, zoom: number): Size {
  const fill = Math.max(frame.width / picture.width, frame.height / picture.height);
  return { width: picture.width * fill * zoom, height: picture.height * fill * zoom };
}

/** Half the size at which the whole picture shows: room for a margin around a logo. */
export function minZoom(picture: Size, frame: Size): number {
  const w = frame.width / picture.width;
  const h = frame.height / picture.height;
  return Math.min(w, h) / Math.max(w, h) / 2;
}

/** The nearest view allowed: a picture larger than the frame leaves no gap at
 *  its sides, a smaller one stays whole inside it. */
export function clampView(view: PictureView, picture: Size, frame: Size): PictureView {
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(picture, frame), view.zoom));
  const size = drawn(picture, frame, zoom);
  const within = (at: number, side: number, room: number) => {
    const limit = Math.abs(side - room) / 2 / room;
    return Math.min(limit, Math.max(-limit, at));
  };
  return { zoom, x: within(view.x, size.width, frame.width), y: within(view.y, size.height, frame.height) };
}

/** Where to draw the picture in a frame of this size. */
export function placePicture(view: PictureView, picture: Size, frame: Size): Size & { left: number; top: number } {
  const size = drawn(picture, frame, view.zoom);
  return {
    ...size,
    left: (frame.width - size.width) / 2 + view.x * frame.width,
    top: (frame.height - size.height) / 2 + view.y * frame.height,
  };
}
