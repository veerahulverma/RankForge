"use client";
import * as React from "react";
import { Dialog as DialogPrimitive, Popover as PopoverPrimitive, Tooltip as TooltipPrimitive, DropdownMenu as Dm, Tabs as TabsPrimitive } from "radix-ui";
import { Check, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

/* Sheet (side / bottom drawer) and Dialog share the Radix Dialog primitive. */
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export function SheetContent({ side = "right", title, description, className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content> & { side?: "left" | "right" | "bottom"; title: string; description?: string }) {
  const pos = {
    right: "inset-y-0 right-0 h-full w-[min(26rem,92vw)] border-l animate-[sheet-in-right_.2s_ease-out]",
    left: "inset-y-0 left-0 h-full w-[min(19rem,86vw)] border-r animate-[sheet-in-left_.2s_ease-out]",
    bottom: "inset-x-0 bottom-0 max-h-[88dvh] rounded-t-xl border-t animate-[sheet-in-bottom_.2s_ease-out]",
  }[side];
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 animate-[fade-in_.15s]" />
      <DialogPrimitive.Content className={cn("fixed z-50 flex flex-col bg-popover text-popover-foreground shadow-xl", pos, className)} {...props}>
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <DialogPrimitive.Title className="truncate text-base font-semibold">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className={cn("text-xs text-muted-foreground", !description && "sr-only")}>{description ?? title}</DialogPrimitive.Description>
          </div>
          <DialogPrimitive.Close aria-label="Close" className="inline-flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-muted">
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export function PopoverContent({ className, align = "start", sideOffset = 6, ...props }: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content align={align} sideOffset={sideOffset} collisionPadding={8} className={cn("z-50 w-72 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg", className)} {...props} />
    </PopoverPrimitive.Portal>
  );
}

export const TooltipProvider = TooltipPrimitive.Provider;
export function Hint({ text, children, className }: { text: string; children?: React.ReactNode; className?: string }) {
  // Click toggles too, so explanations are reachable on touch screens.
  const [open, setOpen] = React.useState(false);
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={setOpen} delayDuration={150}>
      <TooltipPrimitive.Trigger asChild>
        {children ?? (
          <button type="button" aria-label="What does this mean?" onClick={() => setOpen((o) => !o)} className={cn("inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground", className)}>
            <Info className="size-3.5" />
          </button>
        )}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content sideOffset={4} collisionPadding={8} className="z-[60] max-w-64 rounded-md bg-foreground px-2.5 py-1.5 text-xs leading-snug text-background shadow-md">
          {text}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export const DropdownMenu = Dm.Root;
export const DropdownMenuTrigger = Dm.Trigger;
export function DropdownMenuContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof Dm.Content>) {
  return (
    <Dm.Portal>
      <Dm.Content sideOffset={sideOffset} collisionPadding={8} className={cn("z-50 max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] min-w-44 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg", className)} {...props} />
    </Dm.Portal>
  );
}
const itemCls = "relative flex min-h-9 cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50";
export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof Dm.Item>) {
  return <Dm.Item className={cn(itemCls, className)} {...props} />;
}
export function DropdownMenuCheckboxItem({ className, children, ...props }: React.ComponentProps<typeof Dm.CheckboxItem>) {
  return (
    <Dm.CheckboxItem className={cn(itemCls, "pl-8", className)} onSelect={(e) => e.preventDefault()} {...props}>
      <span className="absolute left-2 inline-flex size-4 items-center justify-center">
        <Dm.ItemIndicator><Check className="size-4" /></Dm.ItemIndicator>
      </span>
      {children}
    </Dm.CheckboxItem>
  );
}
export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof Dm.Label>) {
  return <Dm.Label className={cn("px-2 py-1.5 text-xs font-semibold text-muted-foreground", className)} {...props} />;
}
export function DropdownMenuSeparator() {
  return <Dm.Separator className="my-1 h-px bg-border" />;
}

export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, variant = "pill", ...props }: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: "pill" | "underline" }) {
  return (
    <TabsPrimitive.List
      data-variant={variant}
      className={cn("group/tabs flex min-w-0 max-w-full items-center overflow-x-auto scrollbar-thin", variant === "pill" ? "w-fit gap-1 rounded-md bg-muted p-1" : "gap-4 border-b", className)}
      {...props}
    />
  );
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground",
        "group-data-[variant=pill]/tabs:h-(--control-h-sm) group-data-[variant=pill]/tabs:rounded-sm group-data-[variant=pill]/tabs:px-3 group-data-[variant=pill]/tabs:data-[state=active]:bg-card group-data-[variant=pill]/tabs:data-[state=active]:shadow-sm",
        "group-data-[variant=underline]/tabs:-mb-px group-data-[variant=underline]/tabs:border-b-2 group-data-[variant=underline]/tabs:border-transparent group-data-[variant=underline]/tabs:pb-2 group-data-[variant=underline]/tabs:pt-1 group-data-[variant=underline]/tabs:data-[state=active]:border-primary",
        className,
      )}
      {...props}
    />
  );
}
export const TabsContent = TabsPrimitive.Content;
