import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config";

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}
/** Tokens are stored only as SHA-256 hashes, so a database leak does not expose usable tokens. */
export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function key() {
  return createHash("sha256").update(config().ENCRYPTION_KEY).digest();
}
/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> (base64url). Used for 2FA secrets and provider credentials. */
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}
export function decrypt(payload: string) {
  const [v, iv, tag, data] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unsupported ciphertext format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
export function sign(value: string) {
  return createHmac("sha256", config().SESSION_SECRET).update(value).digest("base64url");
}
