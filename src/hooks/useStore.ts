import type { Settings, StoredDocument, Task } from "@/types";
import { DEFAULT_SETTINGS_TIMEZONE } from "@/constants";
import {
  getSettings,
  listDocuments,
  listTasks,
  saveSettings,
} from "@/lib/storage/repositories";
import { useLiveQuery } from "./useLiveQuery";

export const DEFAULT_SETTINGS: Settings = {
  displayName: "",
  timezone: DEFAULT_SETTINGS_TIMEZONE,
  dateFormat: "dd/mm/yyyy",
  theme: "light",
  notifications: {
    inApp: true,
    browser: false,
    reminderLeadHours: 24,
  },
};

export function useDocuments(): StoredDocument[] {
  return useLiveQuery<StoredDocument[]>(listDocuments, []);
}

export function useTasks(): Task[] {
  return useLiveQuery<Task[]>(listTasks, []);
}

export function useSettings(): {
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
} {
  const settings = useLiveQuery<Settings | undefined>(
    getSettings,
    undefined,
  );
  const resolved = settings ?? DEFAULT_SETTINGS;

  return {
    settings: resolved,
    updateSettings: (patch) => {
      void saveSettings({ ...resolved, ...patch });
    },
  };
}
