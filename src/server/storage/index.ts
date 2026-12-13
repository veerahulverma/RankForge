import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../core/config";

/**
 * File storage for generated files (exports). Phase 1 keeps them on local disk under STORAGE_DIR, which
 * the web server and the worker must share. Callers only use keys, so an object store can replace this
 * module later without touching them.
 */
function resolve(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(key) || key.includes("..")) throw new Error("Invalid storage key");
  const root = path.resolve(config().STORAGE_DIR);
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key");
  return full;
}
export async function putFile(key: string, data: Uint8Array) {
  const full = resolve(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
}
/** Returns null when the file is not there (expired and cleaned up, or lost). */
export async function getFile(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolve(key));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export async function deleteFile(key: string) {
  await rm(resolve(key), { force: true });
}
