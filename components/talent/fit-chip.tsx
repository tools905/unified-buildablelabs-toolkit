import { fitLabel, type FitRole } from "@/lib/utils/talent";
import { cn } from "@/lib/utils/cn";

const TONES: Record<FitRole, string> = {
  full_stack: "border-[#275bff]/40 bg-[#0b3fde]/15 text-[#a9b8ff]",
  backend_ai: "border-[#7c8cff]/40 bg-[#7c8cff]/15 text-[#c9ceff]",
  wildcard: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  other: "border-white/15 bg-white/5 text-chrome",
};

// The role an admin thinks someone fits, as a small chip in that role's colour; nothing when unset.
export function FitChip({ fit, other, className }: { fit: FitRole | null; other?: string | null; className?: string }) {
  const label = fitLabel(fit, other);
  if (!fit || !label) return null;
  return <span className={cn("inline-flex max-w-full items-center truncate border px-2 py-0.5 text-[11px] font-medium", TONES[fit], className)}>{label}</span>;
}
