"use client";

import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils/cn";

export function Field({
  label,
  note,
  noteTone = "quiet",
  children,
}: {
  label: string;
  note?: ReactNode;
  noteTone?: "quiet" | "warning" | "error";
  children: (props: { id: string; "aria-describedby": string | undefined }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined })}
      {note ? (
        <p
          id={`${id}-note`}
          className={cn(
            "text-xs tabular-nums",
            noteTone === "quiet" && "text-muted-foreground",
            noteTone === "warning" && "text-amber-400",
            noteTone === "error" && "text-destructive",
          )}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-10 w-full rounded-sm border border-border bg-card px-3 text-sm outline-none transition-colors focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
