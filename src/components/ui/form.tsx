"use client";
import * as React from "react";
import { Checkbox as CheckboxPrimitive, Switch as SwitchPrimitive, Label as LabelPrimitive } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const controlVariants = cva(
  "w-full min-w-0 rounded-md border border-input bg-card text-foreground placeholder:text-muted-foreground/80 transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
  {
    variants: {
      size: {
        sm: "h-(--control-h-sm) px-2.5 text-xs",
        default: "h-(--control-h) px-3 text-sm",
        lg: "h-(--control-h-lg) px-4 text-base",
      },
    },
    defaultVariants: { size: "default" },
  },
);

type ControlSize = VariantProps<typeof controlVariants>["size"];

export function Input({ className, size, ...props }: Omit<React.ComponentProps<"input">, "size"> & { size?: ControlSize }) {
  return <input className={cn(controlVariants({ size }), className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(controlVariants({ size: "default" }), "h-auto min-h-24 py-2", className)} {...props} />;
}

/** Native select: best touch behaviour on phones, styled to match Input. */
export function NativeSelect({ className, size, children, ...props }: Omit<React.ComponentProps<"select">, "size"> & { size?: ControlSize }) {
  return (
    <span className={cn("relative inline-flex w-full min-w-0", className)}>
      <select className={cn(controlVariants({ size }), "appearance-none pr-8 truncate")} {...props}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn("text-sm font-medium leading-none text-foreground", className)} {...props} />;
}

export function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer inline-flex size-4.5 shrink-0 items-center justify-center rounded-sm border border-input bg-card data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator>
        {props.checked === "indeterminate" ? <span className="block h-0.5 w-2.5 bg-current" /> : <Check className="size-3.5" strokeWidth={3} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn("inline-flex h-6 w-10 shrink-0 items-center rounded-full bg-input p-0.5 transition-colors data-[state=checked]:bg-primary", className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4" />
    </SwitchPrimitive.Root>
  );
}

export function Field({ label, hint, error, htmlFor, children, className }: { label: string; hint?: string; error?: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
