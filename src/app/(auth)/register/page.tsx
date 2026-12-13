import { redirect } from "next/navigation";
import { RegisterForm } from "@/features/auth/forms";
import { currentUser } from "@/server/auth/current-user";

export const metadata = { title: "Create account" };

export default async function Page() {
  if (await currentUser()) redirect("/dashboard");
  return <RegisterForm />;
}
