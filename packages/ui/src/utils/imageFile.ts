import { placePicture, type PictureView, type Size } from "./pictureFit";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** The longest data URL a hub takes: a cover has its own limit there, and a
 *  request over 2 MB is refused. */
export const MAX_DATA_URL = 900_000;
export const MAX_COVER_URL = 400_000;

/** Rejects with "not_image", "too_large" or "load_failed". */
export function loadPicture(file: File): Promise<HTMLImageElement> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("not_image"));
  if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error("too_large"));
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    // The decoded picture outlives the URL.
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (img.naturalWidth && img.naturalHeight) resolve(img);
      else reject(new Error("load_failed"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("load_failed"));
    };
    img.src = objectUrl;
  });
}

export const pictureSize = (img: HTMLImageElement): Size => ({ width: img.naturalWidth, height: img.naturalHeight });

/** Draws the framed picture over the whole canvas; one of other proportions
 *  shows the middle of the frame, as a card does with its background. */
export function drawPicture(canvas: HTMLCanvasElement, img: HTMLImageElement, view: PictureView, frame: Size): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  const scale = Math.max(canvas.width / frame.width, canvas.height / frame.height);
  const shown = { width: frame.width * scale, height: frame.height * scale };
  const at = placePicture(view, pictureSize(img), shown);
  ctx.drawImage(img, at.left + (canvas.width - shown.width) / 2, at.top + (canvas.height - shown.height) / 2, at.width, at.height);
}

function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/** The framed picture as a data URL: JPEG, or WebP when some of it is
 *  transparent, which JPEG would turn black. A web view that cannot write WebP
 *  gives PNG, made smaller until it fits. */
export function pictureToDataUrl(img: HTMLImageElement, view: PictureView, frame: Size, longest = MAX_DATA_URL): string {
  for (let shrink = 1; ; shrink *= 0.75) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(frame.width * shrink);
    canvas.height = Math.round(frame.height * shrink);
    drawPicture(canvas, img, view, frame);
    const url = hasTransparency(canvas) ? canvas.toDataURL("image/webp", 0.9) : canvas.toDataURL("image/jpeg", 0.85);
    if (url.length <= longest || canvas.width < 64) return url;
  }
}
