"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, useTasks } from "@/hooks/useStore";
import { getSettings } from "@/lib/storage/repositories";
import { describeDue, findDueReminders, keysToRecord, reminderSummary } from "@/lib/tasks/reminders";
import { useToast } from "@/components/ui/toast";

const STORAGE_KEY = "noticepilot.reminders.delivered";
const MAX_REMEMBERED = 1500;
const CHECK_INTERVAL_MS = 60_000;

function loadDelivered(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

function saveDelivered(keys: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys].slice(-MAX_REMEMBERED)));
  } catch {
    /* storage full or unavailable: worst case a reminder repeats */
  }
}

function showBrowserNotification(title: string, body: string, tag: string): void {
  try {
    // Throws on platforms that only allow service-worker notifications (e.g. Android Chrome).
    new Notification(title, { body, tag });
  } catch {
    /* fall back to the in-app reminder only */
  }
}

/**
 * Delivers deadline reminders while NoticePilot is open in a tab: an in-app
 * toast and/or a browser notification, once per task and due date. Checks on
 * load, whenever tasks change, on window focus and every minute.
 */
export function ReminderWatcher() {
  const tasks = useTasks();
  const { toast } = useToast();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const id = window.setInterval(bump, CHECK_INTERVAL_MS);
    window.addEventListener("focus", bump);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", bump);
    };
  }, []);

  useEffect(() => {
    if (tasks.length === 0) return;
    let cancelled = false;
    void (async () => {
      // Read settings directly so reminders never fire with defaults before the real settings load.
      const settings = (await getSettings()) ?? DEFAULT_SETTINGS;
      if (cancelled) return;
      const { inApp, browser, reminderLeadHours } = settings.notifications;
      const browserReady =
        browser && typeof Notification !== "undefined" && Notification.permission === "granted";
      if (!inApp && !browserReady) return;

      const delivered = loadDelivered();
      const due = findDueReminders(tasks, {
        now: new Date(),
        timezone: settings.timezone,
        leadHours: reminderLeadHours,
        delivered,
      });
      if (due.length === 0) return;

      if (inApp) toast(reminderSummary(due, settings.dateFormat), "info");
      if (browserReady) {
        for (const r of due.slice(0, 3)) {
          showBrowserNotification(
            "NoticePilot reminder",
            `${r.task.title} — ${describeDue(r, settings.dateFormat)}`,
            r.key,
          );
        }
      }
      for (const r of due) for (const key of keysToRecord(r)) delivered.add(key);
      saveDelivered(delivered);
    })();
    return () => {
      cancelled = true;
    };
  }, [tasks, tick, toast]);

  return null;
}
