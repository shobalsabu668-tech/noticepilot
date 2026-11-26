"use client";

import { useEffect } from "react";
import { refreshDemoIfPresent } from "@/lib/demo/seedAction";
import { listDocuments } from "@/lib/storage/repositories";
import {
  lastBackupAt,
  lastBackupNudgeAt,
  recordBackupNudge,
  shouldNudgeBackup,
} from "@/lib/storage/persistence";
import { useToast } from "@/components/ui/toast";

/**
 * One-off upkeep when the app opens:
 *  - keep the sample notice's dates relative to today, so a sample loaded last
 *    week doesn't turn into a list of overdue deadlines;
 *  - remind the user (at most weekly) to export a backup, because everything
 *    lives in this browser only.
 */
export function AppHousekeeping() {
  const { toast } = useToast();

  useEffect(() => {
    void refreshDemoIfPresent().catch(() => undefined);

    const timer = window.setTimeout(() => {
      void listDocuments()
        .then((docs) => {
          const own = docs.filter((d) => !d.isDemo).map((d) => d.createdAt);
          const now = Date.now();
          if (!shouldNudgeBackup({ now, documentCreatedAt: own, lastBackup: lastBackupAt(), lastNudge: lastBackupNudgeAt() })) {
            return;
          }
          recordBackupNudge(now);
          toast(
            "Your documents and tasks are stored only in this browser. Export a backup from Settings so you don't lose them.",
            "info",
          );
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return null;
}
