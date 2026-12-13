"use client";
import * as React from "react";
import { Laptop, Monitor, Moon, Smartphone, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Switch } from "@/components/ui/form";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/display";
import { Hint, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { ACCOUNT } from "@/modules/prototype-data";
import { cn } from "@/lib/utils";
import { PageHeader } from "../bits";
import { useProto, type ColorMode } from "../context";

function Block({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader><div><CardTitle className="text-base">{title}</CardTitle><CardDescription className="mt-0.5">{description}</CardDescription></div></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Profile() {
  const [name, setName] = React.useState(ACCOUNT.name);
  const [saved, setSaved] = React.useState(false);
  const [error, setError] = React.useState<string>();
  return (
    <Block title="Profile" description="How you appear across the workspace.">
      <form className="grid max-w-xl gap-4" onSubmit={(e) => { e.preventDefault(); if (name.trim().length < 2) return setError("Name must be at least 2 characters."); setError(undefined); setSaved(true); }}>
        <Field label="Full name" htmlFor="s-name" error={error}><Input id="s-name" value={name} aria-invalid={!!error} onChange={(e) => { setName(e.target.value); setSaved(false); }} /></Field>
        <Field label="Email" htmlFor="s-email" hint="Changing your email requires verification (Stage 3)."><Input id="s-email" value={ACCOUNT.email} disabled readOnly /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Timezone" htmlFor="s-tz"><NativeSelect id="s-tz" defaultValue="UTC"><option>UTC</option><option>America/New_York</option><option>Europe/London</option><option>Asia/Kolkata</option><option>Asia/Dubai</option></NativeSelect></Field>
          <Field label="Default country database" htmlFor="s-db"><NativeSelect id="s-db" defaultValue="US"><option value="US">United States</option><option value="IN">India</option><option value="GB">United Kingdom</option></NativeSelect></Field>
        </div>
        <div className="flex items-center gap-3"><Button type="submit">Save changes</Button>{saved && <span role="status" className="text-sm text-good">Saved for this session (prototype)</span>}</div>
      </form>
    </Block>
  );
}

function Appearance() {
  const { mode, setMode } = useProto();
  const opts: { id: ColorMode; label: string; icon: typeof Sun }[] = [{ id: "light", label: "Light", icon: Sun }, { id: "dark", label: "Dark", icon: Moon }, { id: "system", label: "System", icon: Monitor }];
  return (
    <Block title="Appearance" description="Choose how the interface looks on this device.">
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

function Security() {
  const [twoFa, setTwoFa] = React.useState(false);
  const [sessions, setSessions] = React.useState([
    { id: "1", device: "Chrome on macOS", where: "Bengaluru, IN", icon: Laptop, current: true },
    { id: "2", device: "Safari on iPhone", where: "Bengaluru, IN", icon: Smartphone, current: false },
    { id: "3", device: "Firefox on Windows", where: "London, GB", icon: Laptop, current: false },
  ]);
  return (
    <Block title="Security" description="Protect your account and review where you're signed in.">
      <div className="grid max-w-2xl gap-5">
        <label className="flex items-center justify-between gap-4">
          <span><span className="block text-sm font-medium">Two-factor authentication</span><span className="text-sm text-muted-foreground">Require a code from an authenticator app at login.</span></span>
          <Switch checked={twoFa} onCheckedChange={setTwoFa} />
        </label>
        <div>
          <p className="mb-2 text-sm font-medium">Active sessions</p>
          <ul className="divide-y rounded-md border">
            {sessions.map((s) => (
              <li key={s.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <s.icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{s.device}</span><span className="text-xs text-muted-foreground">{s.where}</span></span>
                {s.current ? <Badge tone="good">This device</Badge> : <Button variant="outline" size="sm" onClick={() => setSessions((x) => x.filter((y) => y.id !== s.id))}>Revoke</Button>}
              </li>
            ))}
          </ul>
        </div>
        <Hint text="Password changes need the real authentication backend (Stage 3)."><span className="w-fit"><Button variant="outline" disabled>Change password</Button></span></Hint>
      </div>
    </Block>
  );
}

function Notifications() {
  const items = [["Usage limit warnings", "Email me at 80% and 100% of a limit.", true], ["Export ready", "Tell me when a background export finishes.", true], ["Product updates", "Occasional news about new tools.", false]] as const;
  return (
    <Block title="Notifications" description="Decide what we email you about.">
      <ul className="grid max-w-2xl gap-4">
        {items.map(([t, d, on]) => (
          <li key={t}><label className="flex items-center justify-between gap-4"><span><span className="block text-sm font-medium">{t}</span><span className="text-sm text-muted-foreground">{d}</span></span><Switch defaultChecked={on} /></label></li>
        ))}
      </ul>
    </Block>
  );
}

const SECTIONS = [
  { id: "profile", label: "Profile", el: <Profile /> },
  { id: "appearance", label: "Appearance", el: <Appearance /> },
  { id: "security", label: "Security", el: <Security /> },
  { id: "notifications", label: "Notifications", el: <Notifications /> },
];

export function SettingsScreen() {
  const { theme } = useProto();
  const L = theme.layout;
  const header = <PageHeader title="Settings" description="Manage your profile, appearance and security." />;
  if (L.settings === "stacked") {
    return <div className="mx-auto max-w-3xl">{header}<div className="grid gap-4">{SECTIONS.map((s) => <React.Fragment key={s.id}>{s.el}</React.Fragment>)}</div></div>;
  }
  const side = L.settings === "side";
  return (
    <div>
      {header}
      <Tabs defaultValue="profile" orientation={side ? "vertical" : "horizontal"} className={cn(side && "gap-5 md:grid md:grid-cols-[13rem_1fr]")}>
        <TabsList variant={side ? "underline" : L.tabs} className={cn("mb-4", side && "md:mb-0 md:flex-col md:items-stretch md:gap-0.5 md:self-start md:overflow-visible md:border-b-0")}>
          {SECTIONS.map((s) => (
            <TabsTrigger key={s.id} value={s.id} className={cn(side && "md:mb-0! md:min-h-9 md:justify-start md:rounded-md md:border-b-0! md:px-3 md:py-0! md:data-[state=active]:bg-accent md:data-[state=active]:text-accent-foreground")}>{s.label}</TabsTrigger>
          ))}
        </TabsList>
        <div className="min-w-0">{SECTIONS.map((s) => <TabsContent key={s.id} value={s.id}>{s.el}</TabsContent>)}</div>
      </Tabs>
    </div>
  );
}
