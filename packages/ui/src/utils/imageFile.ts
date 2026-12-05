const COVER_WIDTH = 960;
const COVER_HEIGHT = 240;

/** Centre-crops an image file to the profile cover's aspect and returns a JPEG
 *  data URL. Rejects with "not_image", "too_large" or "load_failed". */
export function fileToCoverDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("not_image"));
  if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error("too_large"));
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = COVER_WIDTH;
      canvas.height = COVER_HEIGHT;
      const scale = Math.max(COVER_WIDTH / img.naturalWidth, COVER_HEIGHT / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      canvas.getContext("2d")!.drawImage(img, (COVER_WIDTH - w) / 2, (COVER_HEIGHT - h) / 2, w, h);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("load_failed"));
    };
    img.src = objectUrl;
  });
}
