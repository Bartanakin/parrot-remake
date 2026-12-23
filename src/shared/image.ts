import { tr } from "./i18n.ts";

/** Preparing photos, shared by the app and the Firefox extension. */

/** Longest side 1600 px, JPEG: roughly 150–300 KB each. */
export async function shrink(file: Blob, name = "this file"): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error(tr("Parrot can't read “{name}” as a picture. Try a JPEG or PNG photo.", { name }));
  });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr("Could not prepare the photo.")))), "image/jpeg", 0.82),
  );
}

export const photoFileName = (wordId: string) => `photo-${wordId}-${Date.now()}.jpg`;

/** Data URLs travel safely between the page and the extension's background script. */
export const toDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(tr("Could not read the picture.")));
    reader.readAsDataURL(blob);
  });

export function fromDataUrl(url: string): Blob {
  const [head, data] = url.split(",");
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: head.slice(5).split(";")[0] });
}
