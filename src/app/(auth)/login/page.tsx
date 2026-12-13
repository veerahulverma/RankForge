import { redirect } from "next/navigation";
import { LoginForm } from "@/features/auth/forms";
import { currentUser } from "@/server/auth/current-user";

export const metadata = { title: "Log in" };

export default async function Page() {
  if (await currentUser()) redirect("/dashboard");
  return <LoginForm />;
}
