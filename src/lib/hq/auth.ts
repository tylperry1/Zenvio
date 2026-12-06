import { headers } from "next/headers";
import { adminAccess } from "../admin";
import { getAuth } from "../auth";
import { ApiError, configured } from "../server";

export type HqCeo = {
  userId: string;
  name: string;
  email: string;
};

/**
 * HQ is private to the verified company owner. Delegated staff permissions do
 * not grant HQ access, and the role is re-read from the database on every call
 * so revoking it takes effect immediately.
 */
export async function currentHqCeo(): Promise<HqCeo | null> {
  if (!configured()) return null;
  try {
    const session = await (await getAuth()).api.getSession({
      headers: await headers(),
    });
    if (!session) return null;
    const access = await adminAccess(session.user.id);
    if (!access || access.role !== "master_admin") return null;
    return {
      userId: session.user.id,
      name: session.user.name || session.user.email,
      email: session.user.email,
    };
  } catch {
    return null;
  }
}

export async function requireHqCeo(): Promise<HqCeo> {
  if (!configured())
    throw new ApiError(
      "Zenvio HQ is unavailable because the account database is not configured.",
      503,
    );
  const ceo = await currentHqCeo();
  if (!ceo)
    throw new ApiError(
      "Zenvio HQ is reserved for the company owner. Switch to the master administrator account.",
      403,
    );
  return ceo;
}
