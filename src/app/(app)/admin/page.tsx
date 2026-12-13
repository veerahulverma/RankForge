import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminPage } from "@/features/admin/admin";
import { isStaff } from "@/server/admin/service";
import { currentUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: "Administration" };

/** Only staff reach this page. The admin API checks a specific permission on every call regardless. */
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!isStaff(user)) redirect("/dashboard");
  return <AdminPage />;
}
