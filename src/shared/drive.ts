import { tr } from "./i18n.ts";
import { applyOps, emptyStore } from "./store.ts";
import { DRIVE_FILE_NAME, type Op, type Store } from "./types.ts";

/** Google Drive REST calls against the hidden app-data folder (scope drive.appdata). */

export class DriveAuthError extends Error {}

/** What went wrong, in plain words where you can do something about it. */
export function driveProblem(status: number, body: string): string {
  if (body.includes("storageQuotaExceeded")) return tr("Your Google storage is full, so Drive can't save anything. Free some space at one.google.com/storage, then sync again.");
  return `Google Drive ${status}: ${body}`;
}

async function call(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new DriveAuthError(tr("Google sign-in expired"));
  if (!res.ok) throw new Error(driveProblem(res.status, await res.text()));
  return res;
}

async function findFileId(token: string): Promise<string | undefined> {
  const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}'`);
  const res = await call(
    token,
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)&orderBy=createdTime`,
  );
  const body = (await res.json()) as { files: { id: string }[] };
  return body.files[0]?.id;
}

export async function downloadStore(token: string): Promise<{ store: Store; fileId?: string }> {
  const fileId = await findFileId(token);
  if (!fileId) return { store: emptyStore() };
  const res = await call(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  return { store: (await res.json()) as Store, fileId };
}

async function uploadStore(token: string, store: Store, fileId?: string): Promise<string> {
  const body = JSON.stringify(store);
  if (fileId) {
    await call(token, `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body,
    });
    return fileId;
  }
  const boundary = "parrot" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name: DRIVE_FILE_NAME, parents: ["appDataFolder"] });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const res = await call(token, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
  return ((await res.json()) as { id: string }).id;
}

/** Fetch the latest copy, replay pending operations on it, save it back. Returns the new store. */
export async function syncOps(token: string, ops: Op[]): Promise<Store> {
  const { store, fileId } = await downloadStore(token);
  if (ops.length === 0) return store;
  applyOps(store, ops);
  await uploadStore(token, store, fileId);
  return store;
}

/* ---------- Photos: one file each in the app folder, so the words file stays small ---------- */

export async function uploadPhoto(token: string, image: Blob, name: string): Promise<string> {
  // Drive's multipart upload: a JSON metadata part, then the image bytes (multipart/related).
  const boundary = "parrot" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: ["appDataFolder"] });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: ${image.type || "image/jpeg"}\r\n\r\n`,
    image,
    `\r\n--${boundary}--`,
  ]);
  const res = await call(token, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return ((await res.json()) as { id: string }).id;
}

export async function downloadPhoto(token: string, fileId: string): Promise<Blob> {
  const res = await call(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  return res.blob();
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  try {
    await call(token, `https://www.googleapis.com/drive/v3/files/${fileId}`, { method: "DELETE" });
  } catch (e) {
    if (!String((e as Error).message).includes(" 404")) throw e; // already gone is fine
  }
}
