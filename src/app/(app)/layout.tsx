import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LiveApp } from "@/features/app/live-app";
import { isStaff } from "@/server/admin/service";
import { currentUser } from "@/server/auth/current-user";
import { getProfile } from "@/server/users/service";

/** Everything under this layout requires a signed-in, active user. The API enforces the same rule independently. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const profile = await getProfile(user.userId);
  const colorMode = profile.colorMode === "light" || profile.colorMode === "dark" ? profile.colorMode : "system";
  return (
    <Suspense>
      <LiveApp user={{ name: user.name, email: user.email, emailVerified: user.emailVerified, defaultCountry: profile.defaultCountry, colorMode, isStaff: isStaff(user) }}>{children}</LiveApp>
    </Suspense>
  );
}
