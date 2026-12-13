import { cookies } from "next/headers";
import { AUTH } from "../core/config";
import { AppError } from "../core/errors";
import { resolveSessionToken, type AuthContext } from "./service";

/** The signed-in user for a server component, or null. Suspended accounts count as signed out. */
export async function currentUser(): Promise<AuthContext | null> {
  const token = (await cookies()).get(AUTH.sessionCookie)?.value;
  if (!token) return null;
  try {
    return await resolveSessionToken(token);
  } catch (e) {
    if (e instanceof AppError) return null;
    throw e;
  }
}
