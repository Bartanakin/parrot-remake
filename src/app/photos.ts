import { DriveAuthError, deleteDriveFile, downloadPhoto, uploadPhoto } from "../shared/drive.ts";
import { requestToken } from "./auth.ts";
import { commit, demo, driveToken } from "./data.ts";

/**
 * Photos are shrunk on the device (longest side 1600 px, JPEG) before upload, so each is
 * roughly 150–300 KB. They are cached in the browser so cards open quickly and offline.
 */

const CACHE = "parrot-photos";
const cacheUrl = (id: string) => `/parrot-photo/${encodeURIComponent(id)}`;
const urls = new Map<string, Promise<string>>();
const demoPhotos = new Map<string, string>();

async function withToken<T>(fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await driveToken());
  } catch (e) {
    if (!(e instanceof DriveAuthError)) throw e;
    return fn(await requestToken(""));
  }
}

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error(`Parrot can't read “${file.name}” as a picture. Try a JPEG or PNG photo.`);
  });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare the photo."))), "image/jpeg", 0.82),
  );
}

export async function addPhotos(wordId: string, files: File[]): Promise<void> {
  for (const file of files) {
    const image = await shrink(file);
    const at = new Date().toISOString();
    let id: string;
    if (demo) {
      id = "demo-" + crypto.randomUUID();
      demoPhotos.set(id, URL.createObjectURL(image));
    } else {
      if (!navigator.onLine) throw new Error("You're offline. Photos are saved straight to Google Drive, so connect and try again.");
      id = await withToken((t) => uploadPhoto(t, image, `photo-${wordId}-${Date.now()}.jpg`));
      await caches.open(CACHE).then((c) => c.put(cacheUrl(id), new Response(image))).catch(() => {});
    }
    commit({ type: "addPhoto", at, wordId, photo: { id, addedAt: at } });
  }
}

/** An address the <img> can show: from the browser cache, else downloaded from Drive. */
export function photoUrl(id: string): Promise<string> {
  if (demoPhotos.has(id)) return Promise.resolve(demoPhotos.get(id)!);
  let url = urls.get(id);
  if (!url) {
    url = (async () => {
      const cache = await caches.open(CACHE).catch(() => undefined);
      let blob = await cache?.match(cacheUrl(id)).then((r) => r?.blob());
      if (!blob) {
        blob = await withToken((t) => downloadPhoto(t, id));
        await cache?.put(cacheUrl(id), new Response(blob)).catch(() => {});
      }
      return URL.createObjectURL(blob);
    })();
    url.catch(() => urls.delete(id)); // try again next time
    urls.set(id, url);
  }
  return url;
}

/** Removes the photo from the word now; deleting the Drive file is best effort. */
export function removePhoto(wordId: string, photoId: string) {
  commit({ type: "removePhoto", at: new Date().toISOString(), wordId, photoId });
  forgetPhotoFiles([photoId]);
}

/** After a word or list is deleted: tidy up its photo files (best effort, never blocks). */
export function forgetPhotoFiles(ids: string[]) {
  for (const id of ids) {
    urls.delete(id);
    void caches.open(CACHE).then((c) => c.delete(cacheUrl(id))).catch(() => {});
  }
  if (demo || !ids.length || !navigator.onLine) return;
  void withToken(async (t) => {
    for (const id of ids) await deleteDriveFile(t, id);
  }).catch((e) => console.warn("Parrot: could not delete photo files", e));
}
