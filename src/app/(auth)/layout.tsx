import { Suspense } from "react";
import { AuthLayout } from "@/features/auth/forms";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AuthLayout><Suspense>{children}</Suspense></AuthLayout>;
}
