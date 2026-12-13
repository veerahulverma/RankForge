"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Laptop, Monitor, Moon, Smartphone, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/display";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { FormError, PASSWORD_RULES, PasswordRules } from "@/features/auth/forms";
import { useMe, type Me } from "@/features/app/pages";
import { PlanAndUsage } from "@/features/billing/plan-usage";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { cn, fmtDate } from "@/lib/utils";
import { COUNTRIES } from "@/modules/keyword-research/constants";
import { PageHeader } from "@/prototype/bits";
import { useProto, type ColorMode } from "@/prototype/context";

const TIMEZONES = ["UTC", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Sao_Paulo", "Europe/London", "Europe/Berlin", "Europe/Paris", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];

function Block({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader><div><CardTitle className="text-base">{title}</CardTitle><CardDescription className="mt-0.5">{description}</CardDescription></div></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
function Saved({ show, text = "Saved" }: { show: boolean; text?: string }) {
  return show ? <span role="status" className="inline-flex items-center gap-1 text-sm text-good"><Check className="size-4" />{text}</span> : null;
}
function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">{errorMessage(error)}<Button variant="outline" size="sm" onClick={retry}>Try again</Button></div>;
}

function Profile() {
  const me = useMe();
  return (
    <Block title="Profile" description="How you appear across the workspace.">
      {me.isError ? <LoadError error={me.error} retry={() => me.refetch()} /> : !me.data ? <div className="grid max-w-xl gap-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div> : <ProfileForm me={me.data} />}
    </Block>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [form, setForm] = React.useState({ name: me.profile.name, timezone: me.profile.timezone, defaultCountry: me.profile.defaultCountry });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (v: typeof form) => api("PATCH", "/me", v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["me"] }); router.refresh(); },
    onError: (e) => setErrors(e instanceof ApiError && Object.keys(e.details).length ? e.details : { form: errorMessage(e) }),
  });
  const set = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); save.reset(); };
  return (
    <form noValidate className="grid max-w-xl gap-4" onSubmit={(e) => { e.preventDefault(); if (form.name.trim().length < 2) return setErrors({ name: "Name must be at least 2 characters." }); setErrors({}); save.mutate(form); }}>
      <FormError message={errors.form} />
      <Field label="Full name" htmlFor="s-name" error={errors.name}><Input id="s-name" value={form.name} aria-invalid={!!errors.name} autoComplete="name" onChange={(e) => set({ name: e.target.value })} /></Field>
      <Field label="Email" htmlFor="s-email" hint={me.user.emailVerified ? "Verified. Changing your email address is not available yet." : "Not verified yet — use the link in your confirmation email."}><Input id="s-email" value={me.user.email} disabled readOnly /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Timezone" htmlFor="s-tz"><NativeSelect id="s-tz" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })}>{[...new Set([form.timezone, ...TIMEZONES])].map((t) => <option key={t}>{t}</option>)}</NativeSelect></Field>
        <Field label="Default country" htmlFor="s-db"><NativeSelect id="s-db" value={form.defaultCountry} onChange={(e) => set({ defaultCountry: e.target.value })}>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</NativeSelect></Field>
      </div>
      <div className="flex items-center gap-3"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button><Saved show={save.isSuccess} /></div>
    </form>
  );
}

function Appearance() {
  const { mode, setMode } = useProto();
  const opts: { id: ColorMode; label: string; icon: typeof Sun }[] = [{ id: "light", label: "Light", icon: Sun }, { id: "dark", label: "Dark", icon: Moon }, { id: "system", label: "System", icon: Monitor }];
  return (
    <Block title="Appearance" description="Choose how the interface looks. Saved to your account.">
      <div role="radiogroup" aria-label="Colour mode" className="grid max-w-xl grid-cols-3 gap-2">
        {opts.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={mode === o.id} onClick={() => setMode(o.id)} className={cn("flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-md border text-sm font-medium", mode === o.id ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}>
            <o.icon className="size-5" />{o.label}
          </button>
        ))}
      </div>
    </Block>
  );
}

function ChangePassword() {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api("POST", "/me/password", { currentPassword: current, newPassword: next }),
    onSuccess: () => { setCurrent(""); setNext(""); },
    onError: (e) => setErrors(e instanceof ApiError && Object.keys(e.details).length ? { next: e.details.newPassword ?? "", current: e.details.currentPassword ?? "" } : { form: errorMessage(e) }),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!current) err.current = "Enter your current password.";
    if (!PASSWORD_RULES.every(([, t]) => t(next))) err.next = "Password does not meet the requirements below.";
    setErrors(err);
    if (!Object.keys(err).length) m.mutate();
  };
  return (
    <Block title="Password" description="Changing your password signs you out on your other devices.">
      <form noValidate onSubmit={submit} className="grid max-w-md gap-4">
        <FormError message={errors.form} />
        <Field label="Current password" htmlFor="pw-current" error={errors.current || undefined}><Input id="pw-current" type="password" autoComplete="current-password" aria-invalid={!!errors.current} value={current} onChange={(e) => { setCurrent(e.target.value); m.reset(); }} /></Field>
        <Field label="New password" htmlFor="pw-new" error={errors.next || undefined}><Input id="pw-new" type="password" autoComplete="new-password" aria-invalid={!!errors.next} value={next} onChange={(e) => { setNext(e.target.value); m.reset(); }} /></Field>
        <PasswordRules password={next} />
        <div className="flex items-center gap-3"><Button type="submit" disabled={m.isPending}>{m.isPending ? "Updating…" : "Update password"}</Button><Saved show={m.isSuccess} text="Password updated" /></div>
      </form>
    </Block>
  );
}

function TwoFactor() {
  const me = useMe();
  const qc = useQueryClient();
  const [setup, setSetup] = React.useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [disabling, setDisabling] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [copied, setCopied] = React.useState(false);
  const done = () => { setSetup(null); setCode(""); setPassword(""); setDisabling(false); setError(undefined); qc.invalidateQueries({ queryKey: ["me"] }); };
  const onError = (e: unknown) => setError(e instanceof ApiError && e.details.code ? e.details.code : errorMessage(e));
  const start = useMutation({ mutationFn: () => api<{ secret: string; uri: string }>("POST", "/me/2fa/setup"), onSuccess: (d) => { setSetup(d); setError(undefined); }, onError });
  const enable = useMutation({ mutationFn: () => api("POST", "/me/2fa/enable", { code }), onSuccess: done, onError });
  const disable = useMutation({ mutationFn: () => api("POST", "/me/2fa/disable", { password }), onSuccess: done, onError });
  const on = me.data?.user.twoFactorEnabled;

  return (
    <Block title="Two-factor authentication" description="Require a code from an authenticator app when you log in.">
      <div className="grid max-w-md gap-4">
        {me.isLoading ? <Skeleton className="h-9 w-48" /> : me.isError ? <LoadError error={me.error} retry={() => me.refetch()} /> : on ? (
          <>
            <p className="flex items-center gap-2 text-sm"><Badge tone="good">On</Badge>Your account asks for a code at every login.</p>
            {disabling ? (
              <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!password) return setError("Enter your password."); disable.mutate(); }}>
                <Field label="Confirm with your password" htmlFor="tfa-pw" error={error}><Input id="tfa-pw" type="password" autoComplete="current-password" aria-invalid={!!error} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
                <div className="flex gap-2"><Button type="submit" variant="destructive" disabled={disable.isPending}>{disable.isPending ? "Turning off…" : "Turn off"}</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button></div>
              </form>
            ) : <Button variant="outline" className="w-fit" onClick={() => setDisabling(true)}>Turn off two-factor</Button>}
          </>
        ) : setup ? (
          <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code."); enable.mutate(); }}>
            <ol className="grid list-decimal gap-2 pl-5 text-sm">
              <li>Open your authenticator app and add an account using a setup key.</li>
              <li>Enter this key, then type the 6-digit code the app shows.</li>
            </ol>
            <div className="flex items-center gap-2 rounded-md border bg-muted p-2.5">
              <code className="min-w-0 flex-1 break-all font-mono text-sm">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
              <Button type="button" variant="outline" size="sm" onClick={async () => { await navigator.clipboard.writeText(setup.secret).catch(() => undefined); setCopied(true); }}><Copy className="size-3.5" />{copied ? "Copied" : "Copy"}</Button>
            </div>
            <a href={setup.uri} className="w-fit text-sm font-medium text-link hover:underline">Open in an authenticator app on this device</a>
            <Field label="Authentication code" htmlFor="tfa-code" error={error}><Input id="tfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-invalid={!!error} className="tabular tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
            <div className="flex gap-2"><Button type="submit" disabled={enable.isPending}>{enable.isPending ? "Verifying…" : "Turn on"}</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button></div>
          </form>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm"><Badge tone="neutral">Off</Badge>Only your password protects this account.</p>
            {error && <FormError message={error} />}
            <Button className="w-fit" disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? "Preparing…" : "Set up two-factor"}</Button>
          </>
        )}
      </div>
    </Block>
  );
}

interface SessionRow { id: string; kind: string; device: string; platform: string; ip: string | null; lastSeenAt: string; createdAt: string; current: boolean }
function Sessions() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["sessions"], queryFn: () => api<SessionRow[]>("GET", "/me/sessions") });
  const revoke = useMutation({ mutationFn: (id: string) => api("DELETE", `/me/sessions/${id}`), onSettled: () => qc.invalidateQueries({ queryKey: ["sessions"] }) });
  return (
    <Block title="Active sessions" description="Devices currently signed in to your account.">
      {q.isLoading ? <Skeleton className="h-28 max-w-2xl" /> : q.isError ? <LoadError error={q.error} retry={() => q.refetch()} /> : (
        <>
          {revoke.isError && <div className="mb-3 max-w-2xl"><FormError message={errorMessage(revoke.error)} /></div>}
          <ul className="max-w-2xl divide-y rounded-md border">
            {q.data!.map((s) => {
              const Icon = s.platform === "ios" || s.platform === "android" ? Smartphone : Laptop;
              return (
                <li key={s.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{s.device}</span><span className="block truncate text-xs text-muted-foreground">{s.ip ?? "Unknown address"} · signed in {fmtDate(s.createdAt)}</span></span>
                  {s.current ? <Badge tone="good">This device</Badge> : <Button variant="outline" size="sm" disabled={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Revoke</Button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Block>
  );
}

interface KeyRow { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null }
function ApiKeys() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["api-keys"], queryFn: () => api<KeyRow[]>("GET", "/me/api-keys") });
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [fresh, setFresh] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const create = useMutation({
    mutationFn: () => api<{ key: string }>("POST", "/me/api-keys", { name }),
    onSuccess: (d) => { setFresh(d.key); setCopied(false); setName(""); qc.invalidateQueries({ queryKey: ["api-keys"] }); },
    onError: (e) => setError(e instanceof ApiError && e.details.name ? e.details.name : errorMessage(e)),
  });
  const revoke = useMutation({ mutationFn: (id: string) => api("DELETE", `/me/api-keys/${id}`), onSettled: () => qc.invalidateQueries({ queryKey: ["api-keys"] }) });
  return (
    <Block title="API keys" description="For scripts and integrations. A key can read your account through the REST API; it cannot change security settings.">
      <div className="grid max-w-2xl gap-4">
        {fresh && (
          <div role="status" className="grid gap-2 rounded-md border border-good/40 bg-good/10 p-3 text-sm">
            <span className="font-medium">Copy your new key now. It will not be shown again.</span>
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all font-mono text-xs">{fresh}</code><Button variant="outline" size="sm" onClick={async () => { await navigator.clipboard.writeText(fresh).catch(() => undefined); setCopied(true); }}><Copy className="size-3.5" />{copied ? "Copied" : "Copy"}</Button></div>
            <Button variant="ghost" size="sm" className="w-fit" onClick={() => setFresh(null)}>Done</Button>
          </div>
        )}
        <form noValidate className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return setError("Give the key a name."); setError(undefined); create.mutate(); }}>
          <Field label="New key name" htmlFor="key-name" error={error} className="min-w-48 flex-1"><Input id="key-name" placeholder="e.g. Reporting script" maxLength={60} aria-invalid={!!error} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? "Creating…" : "Create key"}</Button>
        </form>
        {q.isLoading ? <Skeleton className="h-14" /> : q.isError ? <LoadError error={q.error} retry={() => q.refetch()} /> : q.data!.length === 0 ? (
          <p className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground"><KeyRound className="size-4" />You have no API keys.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {q.data!.map((k) => (
              <li key={k.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{k.name}</span><span className="block truncate text-xs text-muted-foreground"><code className="font-mono">{k.prefix}…</code> · created {fmtDate(k.createdAt)} · {k.lastUsedAt ? `last used ${fmtDate(k.lastUsedAt)}` : "never used"}</span></span>
                <Button variant="outline" size="sm" disabled={revoke.isPending && revoke.variables === k.id} onClick={() => revoke.mutate(k.id)}>Revoke</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Block>
  );
}

const SECTIONS = [
  { id: "profile", label: "Profile", el: <Profile /> },
  { id: "appearance", label: "Appearance", el: <Appearance /> },
  { id: "plan", label: "Plan & usage", el: <PlanAndUsage /> },
  { id: "security", label: "Security", el: <div className="grid gap-4"><ChangePassword /><TwoFactor /><Sessions /></div> },
  { id: "api-keys", label: "API keys", el: <ApiKeys /> },
];

export function SettingsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = SECTIONS.some((s) => s.id === params.get("tab")) ? params.get("tab")! : "profile";
  return (
    <div>
      <PageHeader title="Settings" description="Manage your profile, plan, appearance and security." />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/settings?tab=${v}`, { scroll: false })} orientation="vertical" className="gap-5 md:grid md:grid-cols-[13rem_1fr]">
        <TabsList variant="underline" className="mb-4 md:mb-0 md:flex-col md:items-stretch md:gap-0.5 md:self-start md:overflow-visible md:border-b-0">
          {SECTIONS.map((s) => (
            <TabsTrigger key={s.id} value={s.id} className="md:mb-0! md:min-h-9 md:justify-start md:rounded-md md:border-b-0! md:px-3 md:py-0! md:data-[state=active]:bg-accent md:data-[state=active]:text-accent-foreground">{s.label}</TabsTrigger>
          ))}
        </TabsList>
        <div className="min-w-0">{SECTIONS.map((s) => <TabsContent key={s.id} value={s.id}>{s.el}</TabsContent>)}</div>
      </Tabs>
    </div>
  );
}
