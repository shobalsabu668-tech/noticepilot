import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { UploadProvider } from "@/components/documents/upload-provider";
import { ReminderWatcher } from "@/components/tasks/reminder-watcher";
import { AppHousekeeping } from "@/components/layout/app-housekeeping";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <UploadProvider>
      <AppShell>{children}</AppShell>
      <ReminderWatcher />
      <AppHousekeeping />
    </UploadProvider>
  );
}
