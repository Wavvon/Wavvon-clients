const COVER_WIDTH = 960;
const COVER_HEIGHT = 240;

/** Centre-crops an image file to `width`×`height` and returns a JPEG data URL.
 *  Rejects with "not_image", "too_large" or "load_failed". */
export function fileToDataUrl(file: File, width: number, height: number, quality = 0.82): Promise<string> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("not_image"));
  if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error("too_large"));
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      canvas.getContext("2d")!.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("load_failed"));
    };
    img.src = objectUrl;
  });
}

/** The profile cover's aspect. */
export function fileToCoverDataUrl(file: File): Promise<string> {
  return fileToDataUrl(file, COVER_WIDTH, COVER_HEIGHT);
}
