import { LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils/cn";

// Render inside an existing permission check. The label itself never grants access.
export function AdminOnly({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span
      title="Only workspace admins can see this"
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap align-middle text-[10px] font-medium normal-case leading-4 tracking-normal",
        compact ? "text-current" : "border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[#b7c5ff]",
        className,
      )}
    >
      <LockKeyhole aria-hidden="true" size={12} />
      <span className={compact ? "sr-only" : undefined}>Admins only</span>
    </span>
  );
}
