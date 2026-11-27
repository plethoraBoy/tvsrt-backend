"use client";

import * as React from "react";
import {
  Alert,
  type AlertTone,
} from "./alert";
import { cn } from "./cn";
import { Button } from "./button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  type DialogContentProps,
} from "./dialog";
import {
  Dropdown,
  DropdownContent,
  DropdownTrigger,
  type DropdownContentProps,
} from "./dropdown";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  type SheetContentProps,
} from "./sheet";

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Root of the modal composition. Pair it with `ModalContent`, `ModalHeader`,
 * `ModalBody`, and `ModalFooter`.
 */
export const Modal = Dialog;
export const ModalTrigger = DialogTrigger;
export const ModalClose = DialogClose;

export type ModalContentProps = DialogContentProps;

/**
 * Adapter over `DialogContent`. `closeLabel` stays required so the icon-only
 * close control always has a translated accessible name.
 */
export const ModalContent = React.forwardRef<
  React.ComponentRef<typeof DialogContent>,
  ModalContentProps
>(({ className, ...props }, ref) => (
  <DialogContent ref={ref} className={cn("ui-modal-content", className)} {...props} />
));
ModalContent.displayName = "ModalContent";

export const ModalHeader = React.forwardRef<
  React.ComponentRef<typeof DialogHeader>,
  React.ComponentPropsWithoutRef<typeof DialogHeader>
>(({ className, ...props }, ref) => (
  <DialogHeader ref={ref} className={className} data-slot="modal-header" {...props} />
));
ModalHeader.displayName = "ModalHeader";

export const ModalBody = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="body"
    className={cn(
      "ui-modal__body min-h-0 flex-1 overflow-y-auto py-1 text-sm leading-relaxed text-foreground",
      className
    )}
    {...props}
  />
));
ModalBody.displayName = "ModalBody";

export const ModalFooter = React.forwardRef<
  React.ComponentRef<typeof DialogFooter>,
  React.ComponentPropsWithoutRef<typeof DialogFooter>
>(({ className, ...props }, ref) => (
  <DialogFooter ref={ref} className={className} data-slot="modal-footer" {...props} />
));
ModalFooter.displayName = "ModalFooter";

export const ModalTitle = DialogTitle;
export const ModalDescription = DialogDescription;

/* -------------------------------------------------------------------------- */
/* AlertDialog                                                                */
/* -------------------------------------------------------------------------- */

export type AlertDialogTone = Extract<AlertTone, "danger" | "warning" | "info">;

export interface AlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tone?: AlertDialogTone;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Accessible name for the header close control. Defaults to "Close". */
  closeLabel?: string;
  /** Hide the built-in close control for force-choice confirmations. */
  showClose?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Focused confirmation dialog. Visual tone comes from `Alert`; the buttons
 * follow `Button` hover/pressed/focus-visible/disabled semantics.
 */
export function AlertDialog({
  open,
  onOpenChange,
  tone = "danger",
  title,
  description,
  confirmLabel,
  cancelLabel,
  closeLabel = "Close",
  showClose = false,
  loading = false,
  onConfirm,
}: AlertDialogProps) {
  const confirm = () => {
    const result = onConfirm();
    if (result instanceof Promise) {
      void result.then(
        () => onOpenChange(false),
        () => onOpenChange(false)
      );
      return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={closeLabel}
        showClose={showClose}
        className="max-w-md"
      >
        {/* Radix requires a title even though Alert renders the visible copy. */}
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {description ? (
          <DialogDescription className="sr-only">{description}</DialogDescription>
        ) : null}
        <Alert tone={tone} title={title} description={description} />
        <DialogFooter className="justify-end pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "danger" ? "danger" : "primary"}
            onClick={confirm}
            isPending={loading}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* Drawer                                                                     */
/* -------------------------------------------------------------------------- */

/** Root of the drawer composition, backed by the existing Sheet primitives. */
export const Drawer = Sheet;
export const DrawerTrigger = SheetTrigger;
export const DrawerClose = SheetClose;

export type DrawerContentProps = SheetContentProps;

/** Adapter over `SheetContent`; `closeLabel` remains required. */
export const DrawerContent = React.forwardRef<
  React.ComponentRef<typeof SheetContent>,
  DrawerContentProps
>(({ className, style, ...props }, ref) => (
  <SheetContent
    ref={ref}
    className={cn("ui-drawer-content", className)}
    style={{ "--sheet-width": "var(--drawer-width)", ...style } as React.CSSProperties}
    data-slot="drawer-content"
    {...props}
  />
));
DrawerContent.displayName = "DrawerContent";

export const DrawerHeader = React.forwardRef<
  React.ComponentRef<typeof SheetHeader>,
  React.ComponentPropsWithoutRef<typeof SheetHeader>
>(({ className, ...props }, ref) => (
  <SheetHeader ref={ref} className={className} {...props} />
));
DrawerHeader.displayName = "DrawerHeader";

export const DrawerBody = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="body"
    className={cn(
      "ui-drawer__body min-h-0 flex-1 overflow-y-auto py-1 text-sm leading-relaxed text-foreground",
      className
    )}
    {...props}
  />
));
DrawerBody.displayName = "DrawerBody";

export const DrawerFooter = React.forwardRef<
  React.ComponentRef<typeof SheetFooter>,
  React.ComponentPropsWithoutRef<typeof SheetFooter>
>(({ className, ...props }, ref) => (
  <SheetFooter ref={ref} className={className} {...props} />
));
DrawerFooter.displayName = "DrawerFooter";

export const DrawerTitle = SheetTitle;
export const DrawerDescription = SheetDescription;

/* -------------------------------------------------------------------------- */
/* Bottom sheet                                                               */
/* -------------------------------------------------------------------------- */

/** Root and triggers alias the existing Sheet primitives; no second dialog engine. */
export const BottomSheet = Sheet;
export const BottomSheetTrigger = SheetTrigger;
export const BottomSheetClose = SheetClose;

export type BottomSheetContentProps = Omit<SheetContentProps, "side">;

/**
 * Bottom-docked sheet with safe-area padding. Radix keeps focus management,
 * Escape and scroll locking; this wrapper only pins the side and reserves the
 * home-indicator inset on mobile devices.
 */
export const BottomSheetContent = React.forwardRef<
  React.ComponentRef<typeof SheetContent>,
  BottomSheetContentProps
>(({ className, ...props }, ref) => (
  <SheetContent
    ref={ref}
    side="bottom"
    data-slot="bottom-sheet-content"
    className={cn(
      "ui-bottom-sheet-content rounded-t-[var(--radius-xl)] pb-[calc(1rem+env(safe-area-inset-bottom))]",
      className,
    )}
    {...props}
  />
));
BottomSheetContent.displayName = "BottomSheetContent";

export const BottomSheetHeader = SheetHeader;
export const BottomSheetFooter = SheetFooter;
export const BottomSheetTitle = SheetTitle;
export const BottomSheetDescription = SheetDescription;

/* -------------------------------------------------------------------------- */
/* Popover                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Root of the popover composition, backed by `Dropdown`'s positioning,
 * outside-click handling, focus management, and keyboard navigation.
 */
export const Popover = Dropdown;
export const PopoverTrigger = DropdownTrigger;

export type PopoverContentProps = DropdownContentProps;

/**
 * Adapter over `DropdownContent`. Rich React content (forms, lists, arbitrary
 * markup) is supported as `children`; for menu semantics prefer `DropdownItem`
 * so roles and selection state stay correct.
 */
export function PopoverContent(props: PopoverContentProps) {
  return <DropdownContent {...props} />;
}
