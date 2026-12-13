import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("min-w-0 rounded-lg border bg-card text-card-foreground shadow-card", className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-start justify-between gap-2 px-(--card-pad) pt-(--card-pad)", className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return <h3 className={cn("text-sm font-semibold leading-tight", className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-xs text-muted-foreground", className)} {...props} />;
}
export function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("p-(--card-pad)", className)} {...props} />;
}

export const badgeVariants = cva("inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-none", {
  variants: {
    tone: {
      neutral: "border-transparent bg-secondary text-secondary-foreground",
      outline: "border-border text-foreground",
      primary: "border-transparent bg-accent text-accent-foreground",
      good: "border-good/30 bg-good/10 text-good",
      warning: "border-warning/30 bg-warning/10 text-warning",
      serious: "border-serious/30 bg-serious/10 text-serious",
      critical: "border-critical/30 bg-critical/10 text-critical",
      muted: "border-transparent bg-muted text-muted-foreground",
    },
  },
  defaultVariants: { tone: "neutral" },
});
export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;
export function Badge({ className, tone, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-muted", className)} {...props} />;
}

export function Progress({ value, tone = "primary", className, label }: { value: number; tone?: "primary" | "warning" | "critical"; className?: string; label: string }) {
  const color = tone === "critical" ? "bg-critical" : tone === "warning" ? "bg-warning" : "bg-primary";
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className={cn("h-full rounded-full", color)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
