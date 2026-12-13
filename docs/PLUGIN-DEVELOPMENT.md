# Plugin development

Status: **partly built.** What exists today: provider plugins are code in `src/server/providers/plugins`, registered in `registry.ts`; `db:migrate` writes one row per plugin to the `plugins` table (id `provider:<identifier>`, name, version, category, manifest); an administrator can activate or deactivate a plugin in Admin → Providers & plugins (`PATCH /admin/plugins/{id}`, permission `plugins.manage`, audited), and the provider manager skips providers whose plugin is not active. To add a provider plugin see PROVIDER-DEVELOPMENT.md.

Everything below this line is the design for the full system and is **not built yet**: other plugin categories, install / update / uninstall, lifecycle hooks, dependencies, per-plugin settings.

## Categories

SEO tools, API providers, payment gateways, authentication providers, notifications, integrations, export formats, analytics, themes, admin extensions, automation, webhooks.

## Manifest

```ts
interface PluginManifest {
  id: string;                 // unique, kebab-case
  name: string;
  description: string;
  version: string;            // semver
  author: string;
  category: PluginCategory;
  dependencies: { id: string; range: string }[];
  permissions: string[];      // what the plugin may access
  compatibleApp: string;      // semver range of the application
  configSchema: JSONSchema;   // drives the admin settings form
  capabilities: string[];     // e.g. "keyword.overview", "export.xlsx"
}
```

## Lifecycle

Install → Configure → Activate → Deactivate → Update → Uninstall, with hooks `onInstall`, `onActivate`, `onDeactivate`, `onUpdate(from, to)`, `onUninstall`.

Activation is refused when a dependency is missing or inactive, the app version is out of range, required settings are invalid, or another active plugin depends on the one being deactivated.

## Trust model

Plugins are code in this repository (or reviewed packages) registered in a plugin registry at build time. The admin panel enables, disables and configures them; it does **not** upload and execute arbitrary code. Running third-party code would need isolation (separate process or sandbox) and is out of scope for Phase 1.

## Settings

Stored per plugin, validated against `configSchema`. Fields marked secret are encrypted and write-only in the API.
