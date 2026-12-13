"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, Check, CircleAlert, Eye, EyeOff, ListFilter, MailCheck, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Logo } from "@/prototype/shell";

/** Split layout chosen with Theme A: brand panel on large screens, form on the right. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  const points: [typeof BarChart3, string][] = [
    [BarChart3, "Volume, difficulty and intent for every keyword"],
    [ListFilter, "Thousands of ideas with powerful filters"],
    [ShieldCheck, "Transparent limits — no surprise charges"],
  ];
  return (
    <div className="grid min-h-dvh text-sm lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <Logo className="[&>span:first-child]:bg-white/20" />
        <div>
          <h2 className="max-w-md text-3xl font-bold leading-tight tracking-tight">Keyword research your whole team can trust.</h2>
          <ul className="mt-6 grid gap-4 text-sm">
            {points.map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-white/10"><Icon className="size-4" /></span>{text}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs opacity-70">Phase 1 · keyword data comes from a mock provider</p>
      </div>
      <div className="flex items-center justify-center bg-background p-5">
        <div className="w-full max-w-sm"><div className="mb-8 lg:hidden"><Logo /></div>{children}</div>
      </div>
    </div>
  );
}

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

export const PASSWORD_RULES: [string, (p: string) => boolean][] = [
  ["At least 10 characters", (p) => p.length >= 10],
  ["An uppercase and a lowercase letter", (p) => /[a-z]/.test(p) && /[A-Z]/.test(p)],
  ["A number or symbol", (p) => /[\d\W_]/.test(p)],
];
export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="grid gap-1 text-xs">
      {PASSWORD_RULES.map(([label, test]) => {
        const ok = test(password);
        return <li key={label} className={cn("flex items-center gap-1.5", ok ? "text-good" : "text-muted-foreground")}><Check className={cn("size-3.5", !ok && "opacity-30")} />{label}</li>;
      })}
    </ul>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" />{message}</p>;
}

function Heading({ title, body }: { title: string; body: string }) {
  return <div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1><p className="mt-1 text-sm text-muted-foreground">{body}</p></div>;
}

/** Only same-site paths are accepted as a post-login destination. */
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
}

type LoginData = { user?: unknown; twoFactorRequired?: boolean; challengeToken?: string };

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [challenge, setChallenge] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const notice = params.get("reset") ? "Password updated. Log in with your new password." : params.get("signedout") ? "You have been signed out." : null;

  const finish = () => {
    router.replace(safeNext(params.get("next")));
    router.refresh();
  };
  const fail = (e: unknown) => setErrors(e instanceof ApiError && e.code === "validation_failed" && Object.keys(e.details).length ? e.details : { form: errorMessage(e) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) err.email = "Enter a valid email address.";
    if (!password) err.password = "Enter your password.";
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const r = await api<LoginData>("POST", "/auth/login", { email, password, client: "web" });
      if (r.twoFactorRequired) setChallenge(r.challengeToken!);
      else finish();
    } catch (e2) {
      fail(e2);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) return setErrors({ code: "Enter the 6-digit code." });
    setBusy(true);
    try {
      await api("POST", "/auth/2fa/verify", { challengeToken: challenge, code: code.trim() });
      finish();
    } catch (e2) {
      fail(e2);
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <form noValidate onSubmit={verify} className="grid gap-4">
        <Heading title="Two-factor verification" body="Enter the 6-digit code from your authenticator app." />
        <FormError message={errors.form} />
        <Field label="Authentication code" htmlFor="code" error={errors.code}>
          <Input id="code" size="lg" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus aria-invalid={!!errors.code} className="tabular tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Verifying…" : "Verify and continue"}</Button>
        <button type="button" className="text-center text-sm font-medium text-link hover:underline" onClick={() => { setChallenge(null); setCode(""); setErrors({}); }}>Back to login</button>
      </form>
    );
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Heading title="Welcome back" body="Log in to continue your keyword research." />
      {notice && <p role="status" className="rounded-md border border-good/30 bg-good/10 p-2.5 text-sm text-good">{notice}</p>}
      <FormError message={errors.form} />
      <Field label="Email" htmlFor="email" error={errors.email}><Input id="email" size="lg" type="email" inputMode="email" autoComplete="email" aria-invalid={!!errors.email} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password}><PasswordInput id="password" value={password} onChange={setPassword} invalid={!!errors.password} autoComplete="current-password" /></Field>
      <div className="text-right text-sm"><Link href="/forgot-password" className="font-medium text-link hover:underline">Forgot password?</Link></div>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Logging in…" : "Log in"}</Button>
      <p className="text-center text-sm text-muted-foreground">New here? <Link href="/register" className="font-medium text-link hover:underline">Create an account</Link></p>
    </form>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [agree, setAgree] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (name.trim().length < 2) err.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) err.email = "Enter a valid email address.";
    if (!PASSWORD_RULES.every(([, t]) => t(password))) err.password = "Password does not meet the requirements below.";
    if (!agree) err.agree = "You need to accept the terms to continue.";
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      await api("POST", "/auth/register", { name, email, password, client: "web" });
      router.replace("/dashboard");
      router.refresh();
    } catch (e2) {
      if (e2 instanceof ApiError && e2.code === "validation_failed" && Object.keys(e2.details).length) setErrors(e2.details);
      else if (e2 instanceof ApiError && e2.code === "conflict") setErrors({ email: e2.message });
      else setErrors({ form: errorMessage(e2) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Heading title="Create your account" body="Start researching keywords in under a minute." />
      <FormError message={errors.form} />
      <Field label="Full name" htmlFor="name" error={errors.name}><Input id="name" size="lg" autoComplete="name" aria-invalid={!!errors.name} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Email" htmlFor="email" error={errors.email}><Input id="email" size="lg" type="email" inputMode="email" autoComplete="email" aria-invalid={!!errors.email} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password}><PasswordInput id="password" value={password} onChange={setPassword} invalid={!!errors.password} autoComplete="new-password" /></Field>
      <PasswordRules password={password} />
      <div>
        <label className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" checked={agree} onCheckedChange={(v) => setAgree(v === true)} aria-invalid={!!errors.agree} /><span>I agree to the Terms of Service and Privacy Policy.</span></label>
        {errors.agree && <p role="alert" className="mt-1 text-xs text-destructive">{errors.agree}</p>}
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Creating account…" : "Create account"}</Button>
      <p className="text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="font-medium text-link hover:underline">Log in</Link></p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    setBusy(true);
    setError(undefined);
    try {
      await api("POST", "/auth/forgot-password", { email });
      setSent(true);
    } catch (e2) {
      setError(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <div className="grid gap-4 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-good/15 text-good"><MailCheck className="size-6" /></span>
        <Heading title="Check your email" body={`If an account exists for ${email.trim()}, we have sent a link to reset the password. The link works for one hour.`} />
        <Link href="/login" className="text-sm font-medium text-link hover:underline">Back to login</Link>
      </div>
    );
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Heading title="Reset your password" body="Enter your email and we will send you a reset link." />
      <Field label="Email" htmlFor="email" error={error}><Input id="email" size="lg" type="email" inputMode="email" autoComplete="email" aria-invalid={!!error} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</Button>
      <p className="text-center text-sm"><Link href="/login" className="font-medium text-link hover:underline">Back to login</Link></p>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const [password, setPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!PASSWORD_RULES.every(([, t]) => t(password))) return setErrors({ password: "Password does not meet the requirements below." });
    setBusy(true);
    try {
      await api("POST", "/auth/reset-password", { token, password });
      router.replace("/login?reset=1");
    } catch (e2) {
      if (e2 instanceof ApiError && e2.details.password) setErrors({ password: e2.details.password });
      else setErrors({ form: errorMessage(e2) });
    } finally {
      setBusy(false);
    }
  };
  if (!token) {
    return (
      <div className="grid gap-4">
        <Heading title="Reset link not valid" body="This page needs the link from your reset email. Request a new one if yours has expired." />
        <Button asChild size="lg"><Link href="/forgot-password">Request a new link</Link></Button>
      </div>
    );
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Heading title="Choose a new password" body="You will be signed out everywhere and can log in with the new password." />
      <FormError message={errors.form} />
      <Field label="New password" htmlFor="password" error={errors.password}><PasswordInput id="password" value={password} onChange={setPassword} invalid={!!errors.password} autoComplete="new-password" /></Field>
      <PasswordRules password={password} />
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Saving…" : "Set new password"}</Button>
      {errors.form && <p className="text-center text-sm"><Link href="/forgot-password" className="font-medium text-link hover:underline">Request a new link</Link></p>}
    </form>
  );
}

export function VerifyEmail() {
  const token = useSearchParams().get("token");
  const [state, setState] = React.useState<"working" | "done" | "failed">(token ? "working" : "failed");
  const [message, setMessage] = React.useState("This page needs the link from your confirmation email.");
  const started = React.useRef(false);
  React.useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api("POST", "/auth/verify-email", { token })
      .then(() => setState("done"))
      .catch((e) => { setMessage(errorMessage(e)); setState("failed"); });
  }, [token]);
  if (state === "working") return <p role="status" className="text-center text-muted-foreground">Confirming your email…</p>;
  return (
    <div className="grid gap-4 text-center">
      <span className={cn("mx-auto flex size-12 items-center justify-center rounded-full", state === "done" ? "bg-good/15 text-good" : "bg-destructive/10 text-destructive")}>{state === "done" ? <MailCheck className="size-6" /> : <CircleAlert className="size-6" />}</span>
      <Heading title={state === "done" ? "Email confirmed" : "We could not confirm your email"} body={state === "done" ? "Thanks — your email address is verified." : `${message} You can request a new link from your dashboard.`} />
      <Button asChild size="lg"><Link href="/dashboard">Continue</Link></Button>
    </div>
  );
}
