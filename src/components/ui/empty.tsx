import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A small stack of paper behind the icon — the product's material, at rest. */
function PaperStack({ children }: { children?: ReactNode }) {
  return (
    <div aria-hidden className="relative mb-5 h-[76px] w-[64px]">
      <span className="absolute inset-0 -rotate-[8deg] rounded-[6px] border border-ink-200 bg-paper-100" />
      <span className="absolute inset-0 rotate-[5deg] rounded-[6px] border border-ink-200 bg-paper-50" />
      <span className="absolute inset-0 flex flex-col gap-1.5 rounded-[6px] border border-ink-200 bg-white px-2.5 pt-3 shadow-sheet">
        <span className="h-1 w-8 rounded-full bg-ink-200" />
        <span className="h-1 w-10 rounded-full bg-ink-100" />
        <span className="h-1 w-6 rounded-full bg-hl/80" />
        <span className="h-1 w-9 rounded-full bg-ink-100" />
      </span>
      {children && (
        <span className="absolute -bottom-2 -right-3 flex h-8 w-8 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-500 shadow-card [&_svg]:h-4 [&_svg]:w-4">
          {children}
        </span>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-300/80 bg-white/50 px-6 py-12 text-center",
        className,
      )}
    >
      <PaperStack>{icon}</PaperStack>
      <h3 className="font-display text-2xl font-normal leading-tight text-ink-900">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-500">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
