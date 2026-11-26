"use client";

import { useEffect, useState } from "react";
import { getAiStatus } from "@/lib/ai/assist";
import type { AiStatus } from "@/lib/ai/clientApi";

/** Whether live AI is configured (null while loading). Fetched once per page load. */
export function useAiStatus(): AiStatus | null {
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    let alive = true;
    void getAiStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);
  return status;
}
