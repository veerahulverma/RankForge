"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/display";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { useMe } from "@/features/app/pages";
import { PageHeader } from "@/prototype/bits";
import { Overview } from "./overview";
import { PlansAndLimits } from "./plans";
import { Roles } from "./roles";
import { NoAccess, useCan } from "./shared";
import { Providers } from "./providers";
import { Activity, SystemSettings } from "./system";
import { Users } from "./users";

/** Each tab is shown only to roles that can load it; the API enforces the same permissions. */
const TABS = [
  { id: "overview", label: "Overview", any: ["stats.read"], el: <Overview /> },
  { id: "users", label: "Users", any: ["users.read"], el: <Users /> },
  { id: "roles", label: "Roles", any: ["users.read"], el: <Roles /> },
  { id: "plans", label: "Plans & limits", any: ["billing.read"], el: <PlansAndLimits /> },
  { id: "providers", label: "Providers & plugins", any: ["providers.read"], el: <Providers /> },
  { id: "activity", label: "Activity", any: ["logs.read", "audit.read", "jobs.read", "providers.read"], el: <Activity /> },
  { id: "settings", label: "Settings", any: ["settings.manage"], el: <SystemSettings /> },
];

export function AdminPage() {
  const router = useRouter();
  const params = useSearchParams();
  const me = useMe();
  const can = useCan();
  const tabs = TABS.filter((t) => t.any.some(can));
  const tab = tabs.some((t) => t.id === params.get("tab")) ? params.get("tab")! : tabs[0]?.id;
  return (
    <div>
      <PageHeader title="Administration" description="Users, plans, limits, data providers and system activity." />
      {!me.data ? <Skeleton className="h-64" /> : !tab ? <NoAccess what="any admin area" /> : (
        <Tabs value={tab} onValueChange={(v) => router.replace(`/admin?tab=${v}`, { scroll: false })}>
          <TabsList variant="underline" className="mb-4">{tabs.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}</TabsList>
          {tabs.map((t) => <TabsContent key={t.id} value={t.id}>{t.el}</TabsContent>)}
        </Tabs>
      )}
    </div>
  );
}
