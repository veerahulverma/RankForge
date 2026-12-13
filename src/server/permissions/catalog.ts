/** Permission catalog: "module.action". Roles are seeded from here; custom roles are edited in the admin panel (Stage 4). */
export const PERMISSIONS = {
  "users.read": "View users, their sessions, devices and history",
  "users.create": "Create users",
  "users.update": "Edit user information, tags and notes",
  "users.suspend": "Suspend, ban and reactivate accounts",
  "users.sessions.revoke": "Revoke user sessions and devices",
  "users.impersonate": "Sign in as another user (audited)",
  "roles.manage": "Create roles and assign permissions",
  "plans.manage": "Create and edit subscription plans",
  "subscriptions.manage": "Assign and change user subscriptions",
  "limits.manage": "Define limits, overrides and reset usage",
  "billing.read": "View invoices and payments",
  "billing.manage": "Create invoices, record payments and refunds",
  "providers.read": "View API providers, health and logs",
  "providers.manage": "Configure API providers, accounts and routing",
  "plugins.manage": "Install, configure and activate plugins",
  "settings.manage": "Change system settings",
  "logs.read": "View system, API and error logs",
  "audit.read": "View the audit log",
  "jobs.read": "View background jobs",
  "stats.read": "View admin dashboard statistics",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
/** In the catalog for features that are planned but not built: no endpoint checks these yet. Shown as "Not used yet". */
export const RESERVED_PERMISSIONS: PermissionKey[] = ["users.create", "users.update", "users.impersonate", "billing.manage"];
const ALL = Object.keys(PERMISSIONS) as PermissionKey[];

export const SYSTEM_ROLES: { key: string; name: string; description: string; permissions: PermissionKey[] | "*" }[] = [
  { key: "super_admin", name: "Super administrator", description: "Full access, including role management.", permissions: "*" },
  { key: "admin", name: "Administrator", description: "Everything except role management.", permissions: ALL.filter((p) => p !== "roles.manage") },
  { key: "support", name: "Support staff", description: "Help users with their accounts.", permissions: ["users.read", "users.update", "users.suspend", "users.sessions.revoke", "logs.read"] },
  { key: "billing_manager", name: "Billing manager", description: "Plans, subscriptions and payments.", permissions: ["users.read", "billing.read", "billing.manage", "subscriptions.manage", "plans.manage"] },
  { key: "developer", name: "Developer", description: "Providers, plugins, logs and jobs.", permissions: ["providers.read", "providers.manage", "plugins.manage", "logs.read", "jobs.read"] },
  { key: "analyst", name: "Analyst", description: "Read-only statistics and logs.", permissions: ["stats.read", "users.read", "logs.read", "providers.read"] },
  { key: "user", name: "User", description: "A regular customer account with no admin access.", permissions: [] },
];
