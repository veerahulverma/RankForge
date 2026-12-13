"use client";
import * as React from "react";
import { Button } from "./button";

type ButtonProps = React.ComponentProps<typeof Button>;

/**
 * A button for actions that cannot be undone. The first press asks, in place; the second one acts.
 * Used for every destructive action so they all behave the same way.
 */
export function ConfirmButton({ question, confirmLabel = "Confirm", onConfirm, pending, pendingLabel, children, ...trigger }: Omit<ButtonProps, "onClick"> & { question?: string; confirmLabel?: string; onConfirm: () => void; pending?: boolean; pendingLabel?: string }) {
  const [asking, setAsking] = React.useState(false);
  if (!asking && !pending) return <Button type="button" {...trigger} onClick={() => setAsking(true)}>{children}</Button>;
  return (
    <span role="group" aria-label={question ?? "Confirm"} className="inline-flex flex-wrap items-center gap-1.5">
      {question && <span className="text-sm">{question}</span>}
      <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={() => { setAsking(false); onConfirm(); }}>{pending ? pendingLabel ?? "Working…" : confirmLabel}</Button>
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setAsking(false)}>Cancel</Button>
    </span>
  );
}
