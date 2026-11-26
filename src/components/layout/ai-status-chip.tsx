"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { checkAiStatus, type AiStatus } from "@/lib/ai/clientApi";
import { cn } from "@/lib/utils";

export function AiStatusChip({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState<AiStatus | null>(null);

  useEffect(() => {
    let mounted = true;
    checkAiStatus()
      .then((s) => mounted && setStatus(s))
      .catch(() => mounted && setStatus({ available: false, model: "", demoMode: true }));
    return () => {
      mounted = false;
    };
  }, []);

  const live = status?.available;
  const demo = status?.demoMode;

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border px-2.5 py-2 font-mono text-[11px] font-medium",
        live
          ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
          : "border-hl/25 bg-hl/10 text-hl",
      )}
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="flex items-center gap-1.5">
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            live ? "bg-emerald-400" : "bg-hl",
          )}
          aria-hidden
        />
        {live
          ? `Gemini live${status?.model ? ` · ${status.model}` : ""}`
          : demo || status === null
            ? "Offline analysis"
            : "AI unavailable"}
      </span>
    </div>
  );
}
