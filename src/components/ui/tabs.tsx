"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface TabItem {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: number;
}

/**
 * Tabs with the highlighter as the active indicator: the active label gets a
 * marker stroke that sweeps in from the left.
 */
export function Tabs({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: TabItem[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "flex gap-1 overflow-x-auto border-b border-ink-200 px-1 scrollbar-thin",
        className,
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              "group relative flex shrink-0 items-center gap-1.5 px-3 py-3 text-sm font-medium transition-colors duration-150",
              isActive ? "text-ink-950" : "text-ink-500 hover:text-ink-900",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-x-2 bottom-2.5 h-[9px] origin-left rounded-[3px] bg-hl/80",
                isActive ? "animate-hl-sweep" : "scale-x-0",
              )}
            />
            <span className="relative flex items-center gap-1.5">
              {tab.icon}
              {tab.label}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  className={cn(
                    "ml-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold leading-none",
                    isActive ? "bg-ink-950 text-white" : "bg-ink-100 text-ink-600",
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </span>
            {isActive && (
              <span aria-hidden className="absolute inset-x-0 -bottom-px h-[2px] bg-ink-950" />
            )}
          </button>
        );
      })}
    </div>
  );
}
