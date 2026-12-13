"use client";
import * as React from "react";
import { BarChart3, Check, Eye, EyeOff, Info, ListFilter, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Card, CardContent } from "@/components/ui/display";
import { cn } from "@/lib/utils";
import { useProto } from "../context";
import { Logo } from "../shell";

function PasswordInput({ id, value, onChange, invalid, autoComplete }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; autoComplete: string }) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input id={id} size="lg" type={show ? "text" : "password"} autoComplete={autoComplete} aria-invalid={invalid} className="pr-11" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)} className="absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

const RULES: [string, (p: string) => boolean][] = [
  ["At least 10 characters", (p) => p.length >= 10],
  ["An uppercase and a lowercase letter", (p) => /[a-z]/.test(p) && /[A-Z]/.test(p)],
  ["A number or symbol", (p) => /[\d\W_]/.test(p)],
];

function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { go } = useProto();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [agree, setAgree] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [done, setDone] = React.useState(false);
  const reg = mode === "register";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (reg && name.trim().length < 2) err.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) err.email = "Enter a valid email address.";
    if (reg ? !RULES.every(([, t]) => t(password)) : !password) err.password = reg ? "Password does not meet the requirements below." : "Enter your password.";
    if (reg && !agree) err.agree = "You need to accept the terms to continue.";
    setErrors(err);
    if (!Object.keys(err).length) setDone(true);
  };

  if (done) {
    return (
      <div className="grid gap-4 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-good/15 text-good"><Check className="size-6" /></span>
        <div>
          <h1 className="text-xl font-semibold">{reg ? "Form validated" : "Credentials accepted"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">This is a theme prototype: no account was {reg ? "created" : "checked"} and nothing was sent anywhere. Real authentication is built in Stage 3.</p>
        </div>
        <Button size="lg" onClick={() => go("dashboard")}>Continue to dashboard</Button>
      </div>
    );
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{reg ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{reg ? "Start researching keywords in under a minute." : "Log in to continue your keyword research."}</p>
      </div>
      {reg && <Field label="Full name" htmlFor="name" error={errors.name}><Input id="name" size="lg" autoComplete="name" aria-invalid={!!errors.name} value={name} onChange={(e) => setName(e.target.value)} /></Field>}
      <Field label="Email" htmlFor="email" error={errors.email}><Input id="email" size="lg" type="email" inputMode="email" autoComplete="email" aria-invalid={!!errors.email} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password}>
        <PasswordInput id="password" value={password} onChange={setPassword} invalid={!!errors.password} autoComplete={reg ? "new-password" : "current-password"} />
      </Field>
      {reg ? (
        <>
          <ul className="grid gap-1 text-xs">
            {RULES.map(([label, test]) => {
              const ok = test(password);
              return <li key={label} className={cn("flex items-center gap-1.5", ok ? "text-good" : "text-muted-foreground")}><Check className={cn("size-3.5", !ok && "opacity-30")} />{label}</li>;
            })}
          </ul>
          <div>
            <label className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" checked={agree} onCheckedChange={(v) => setAgree(v === true)} aria-invalid={!!errors.agree} /><span>I agree to the Terms of Service and Privacy Policy.</span></label>
            {errors.agree && <p role="alert" className="mt-1 text-xs text-destructive">{errors.agree}</p>}
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 text-sm">
          <label className="flex items-center gap-2"><Checkbox defaultChecked />Remember this device</label>
          <span className="text-muted-foreground" title="Password reset is built in Stage 3">Forgot password? <span className="text-xs">(Stage 3)</span></span>
        </div>
      )}
      <Button type="submit" size="lg" className="w-full">{reg ? "Create account" : "Log in"}</Button>
      <p className="text-center text-sm text-muted-foreground">
        {reg ? "Already have an account?" : "New here?"}{" "}
        <button type="button" className="font-medium text-link hover:underline" onClick={() => go(reg ? "login" : "register")}>{reg ? "Log in" : "Create an account"}</button>
      </p>
      <p className="flex items-start gap-1.5 rounded-md bg-muted p-2.5 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />Prototype form: validation works, but nothing is submitted or stored.</p>
    </form>
  );
}

export function AuthScreen({ mode }: { mode: "login" | "register" }) {
  const { theme } = useProto();
  const L = theme.layout;
  if (L.auth === "split") {
    return (
      <div className="grid min-h-dvh lg:grid-cols-2">
        <div className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex" style={theme.id === "a" ? { background: "var(--primary)", color: "var(--primary-foreground)" } : undefined}>
          <Logo className={theme.id === "a" ? "[&>span:first-child]:bg-white/20" : undefined} />
          <div>
            <h2 className="max-w-md text-3xl font-bold leading-tight tracking-tight">Keyword research your whole team can trust.</h2>
            <ul className="mt-6 grid gap-4 text-sm">
              {[[BarChart3, "Volume, difficulty and intent for every keyword"], [ListFilter, "Thousands of ideas with powerful filters"], [ShieldCheck, "Transparent limits — no surprise charges"]].map(([Icon, text]) => {
                const I = Icon as typeof BarChart3;
                return <li key={text as string} className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-white/10"><I className="size-4" /></span>{text as string}</li>;
              })}
            </ul>
          </div>
          <p className="text-xs opacity-70">Theme prototype · mock data</p>
        </div>
        <div className="flex items-center justify-center bg-background p-5">
          <div className="w-full max-w-sm"><div className="mb-8 lg:hidden"><Logo /></div><AuthForm key={mode} mode={mode} /></div>
        </div>
      </div>
    );
  }
  const plain = theme.id === "b";
  return (
    <div className={cn("flex min-h-dvh flex-col items-center justify-center gap-6 p-4", plain ? "bg-background" : "bg-muted")}>
      <Logo />
      {plain ? (
        <div className="w-full max-w-sm border bg-card p-5"><AuthForm key={mode} mode={mode} /></div>
      ) : (
        <Card className="w-full max-w-md"><CardContent className="sm:p-8"><AuthForm key={mode} mode={mode} /></CardContent></Card>
      )}
      {theme.id === "d" && <p className="max-w-sm text-center text-sm text-muted-foreground">New to SEO? No problem — we explain every number in plain language.</p>}
    </div>
  );
}
