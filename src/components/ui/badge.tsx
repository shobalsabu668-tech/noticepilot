import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

const TONES: Record<Tone, string> = {
  neutral: "border-ink-200 bg-ink-50 text-ink-700",
  brand: "border-brand-100 bg-brand-50 text-brand-700",
  success: "border-emerald-200/70 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200/80 bg-amber-50 text-amber-800",
  danger: "border-rose-200/80 bg-rose-50 text-rose-700",
  info: "border-sky-200/70 bg-sky-50 text-sky-800",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-[3px] font-mono text-[11px] font-medium leading-none tracking-[0.01em]",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
