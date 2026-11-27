"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";
import { CloseButton } from "./buttons-extra";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetPortal = DialogPrimitive.Portal;

export const SheetOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-[var(--z-sheet)] bg-[var(--overlay)]", className)}
    {...props}
  />
));
SheetOverlay.displayName = "SheetOverlay";

export const sheetContentVariants = cva(
  "ui-sheet-content fixed z-[var(--z-sheet)] flex max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] flex-col gap-4 overflow-y-auto bg-[var(--drawer-background,var(--card))] p-4 text-[var(--drawer-text,var(--foreground))] shadow-[var(--shadow-md)] focus:outline-none sm:p-6",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 max-h-[min(85vh,calc(100dvh-1rem))] border-b border-[var(--drawer-border,var(--border))]",
        right:
          "inset-y-0 right-0 h-[100dvh] max-h-[100dvh] w-[min(var(--sheet-width,var(--layout-sheet-width)),100vw)] border-l border-[var(--drawer-border,var(--border))]",
        bottom: "inset-x-0 bottom-0 max-h-[min(85vh,calc(100dvh-1rem))] border-t border-[var(--drawer-border,var(--border))]",
        left: "inset-y-0 left-0 h-[100dvh] max-h-[100dvh] w-[min(var(--sheet-width,var(--layout-sheet-width)),100vw)] border-r border-[var(--drawer-border,var(--border))]",
      },
    },
    defaultVariants: { side: "right" },
  }
);

export interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    VariantProps<typeof sheetContentVariants> {
  /** Translated accessible label for the built-in icon-only close button. */
  closeLabel: string;
  showClose?: boolean;
  /** Extra classes for the backdrop, e.g. to align it with a docked panel. */
  overlayClassName?: string;
}

export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, side = "right", closeLabel, showClose = true, overlayClassName, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay className={overlayClassName} />
    <DialogPrimitive.Content
      ref={ref}
      data-slot="sheet-content"
      data-side={side}
      className={cn(sheetContentVariants({ side }), className)}
      {...props}
    >
      {children}
      {showClose ? (
        <DialogPrimitive.Close asChild>
          <CloseButton
            label={closeLabel}
            variant="ghost"
            size="sm"
            className="absolute right-4 top-4"
          />
        </DialogPrimitive.Close>
      ) : null}
    </DialogPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = "SheetContent";

export const SheetHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("flex min-w-0 flex-col gap-2 pr-10 text-left", className)} {...props} />
));
SheetHeader.displayName = "SheetHeader";

export const SheetFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("mt-auto flex min-w-0 flex-wrap items-center justify-end gap-2", className)}
    {...props}
  />
));
SheetFooter.displayName = "SheetFooter";

export const SheetTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold tracking-tight", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

export const SheetDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-[var(--muted-foreground)]", className)}
    {...props}
  />
));
SheetDescription.displayName = "SheetDescription";
