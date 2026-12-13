import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";

// Argon2id (algorithm id 2) with OWASP-recommended minimums.
const OPTS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(200)
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p), "Include an uppercase and a lowercase letter.")
  .refine((p) => /[\d\W_]/.test(p), "Include a number or symbol.");

export function hashPassword(password: string) {
  return hash(password, OPTS);
}
export async function verifyPassword(hashValue: string, password: string) {
  try {
    return await verify(hashValue, password);
  } catch {
    return false;
  }
}
/** A real hash to verify against when the user does not exist, so timing does not reveal which emails are registered. */
export const DUMMY_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Qm9ndXNIYXNoVmFsdWVGb3JUaW1pbmdQdXJwb3Nlcw";
