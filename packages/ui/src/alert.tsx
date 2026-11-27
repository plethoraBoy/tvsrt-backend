import * as React from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { cn } from "./cn";

export type AlertTone = "neutral" | "success" | "warning" | "danger" | "info";

const toneStyles: Record<AlertTone, { container: string; icon: string }> = {
  neutral: { container: "border-line bg-secondary", icon: "text-muted" },
  success: { container: "border-success/30 bg-success-bg", icon: "text-success" },
  warning: { container: "border-warning/30 bg-warning-bg", icon: "text-warning" },
  danger: { container: "border-danger/30 bg-danger-bg", icon: "text-danger" },
  info: { container: "border-info/30 bg-info-bg", icon: "text-info" },
};

const toneIcons: Record<AlertTone, React.ComponentType<{ size?: number; "aria-hidden"?: boolean }>> = {
  neutral: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  danger: AlertCircle,
  info: Info,
};

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: AlertTone;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

/** Tone-based notification strip. */
export function Alert({
  tone = "info",
  title,
  description,
  icon,
  action,
  className,
  children,
  ...props
}: AlertProps) {
  const Icon = toneIcons[tone];
  const styles = toneStyles[tone];

  return (
    <div
      role="status"
      data-tone={tone}
      className={cn("ui-alert flex items-start gap-3 rounded-[var(--radius-md)] border p-3", styles.container, className)}
      {...props}
    >
      <span className={cn("ui-alert__icon mt-0.5 shrink-0", styles.icon)} aria-hidden>
        {icon ?? <Icon size={16} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {description ? <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p> : null}
        {children}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
