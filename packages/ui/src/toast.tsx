"use client";

import * as React from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";

export type ToastTone = "default" | "success" | "error" | "warning" | "info";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  duration?: number;
  /** Optional inline action rendered as a real button. */
  actionLabel?: string;
  onAction?: () => void;
  /** Hide the built-in close button for a specific toast. */
  showClose?: boolean;
  /** Show the animated progress indicator for a specific toast. */
  showProgress?: boolean;
}

interface ToastRecord extends ToastOptions {
  id: string;
  open: boolean;
}

export interface ToastContextValue {
  /** Enqueue a toast and return its id so it can be dismissed early. */
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside a ToastProvider");
  }
  return context;
}

const toneIcons: Record<ToastTone, LucideIcon> = {
  default: Info,
  success: CheckCircle2,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
};

export interface ToastProviderProps {
  children: React.ReactNode;
  /** Author-localized announcement label supplied by the consuming app. */
  label: string;
  /** Translated accessible label for the icon-only close button. */
  closeLabel: string;
  duration?: number;
}

export function ToastProvider({
  children,
  label,
  closeLabel,
  duration,
}: ToastProviderProps) {
  const [toasts, setToasts] = React.useState<ToastRecord[]>([]);
  const idBase = React.useId();
  const sequence = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback(
    (options: ToastOptions) => {
      sequence.current += 1;
      const id = `${idBase}-toast-${sequence.current}`;
      setToasts((current) => [
        ...current,
        { ...options, id, open: true, tone: options.tone ?? "default" },
      ]);
      return id;
    },
    [idBase]
  );

  const context = React.useMemo<ToastContextValue>(
    () => ({ toast, dismiss }),
    [toast, dismiss]
  );

  return (
    <ToastPrimitive.Provider label={label} duration={duration}>
      <ToastContext.Provider value={context}>{children}</ToastContext.Provider>
      {toasts.map((item) => {
        const tone = item.tone ?? "default";
        const Icon = toneIcons[tone];
        return (
          <ToastPrimitive.Root
            key={item.id}
            open={item.open}
            duration={item.duration}
            data-tone={tone}
            data-slot="toast"
            className="ui-toast flex w-full items-start gap-3 rounded-[var(--toast-radius)] border p-[var(--toast-padding)] text-[var(--foreground)] shadow-[var(--toast-shadow)]"
            onOpenChange={(open) => {
              if (!open) dismiss(item.id);
            }}
          >
            <Icon size={18} aria-hidden data-slot="toast-icon" className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <ToastPrimitive.Title className="text-sm font-semibold">
                {item.title}
              </ToastPrimitive.Title>
              {item.description ? (
                <ToastPrimitive.Description className="text-xs opacity-80">
                  {item.description}
                </ToastPrimitive.Description>
              ) : null}
              {item.actionLabel ? (
                <button
                  type="button"
                  data-slot="toast-action"
                  className="mt-1 text-xs font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus,var(--primary))]"
                  onClick={() => {
                    item.onAction?.();
                    dismiss(item.id);
                  }}
                >
                  {item.actionLabel}
                </button>
              ) : null}
            </div>
            {item.showProgress !== false ? (
              <span
                data-slot="toast-progress"
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-0.5 bg-current opacity-30"
              />
            ) : null}
            {item.showClose !== false ? (
              <ToastPrimitive.Close
                type="button"
                data-slot="toast-close"
                aria-label={closeLabel}
                className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-md)] opacity-80 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus,var(--primary))]"
              >
                <X size={16} aria-hidden="true" />
              </ToastPrimitive.Close>
            ) : null}
          </ToastPrimitive.Root>
        );
      })}
      <ToastPrimitive.Viewport
        label={label}
        className="ui-toast-viewport fixed bottom-4 right-4 z-[var(--z-toast)] flex w-[var(--toast-width)] list-none flex-col gap-2 outline-none"
      />
    </ToastPrimitive.Provider>
  );
}
