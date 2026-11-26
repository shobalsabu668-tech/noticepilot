"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  CalendarRange,
  Files,
  LayoutDashboard,
  ListChecks,
  MessageSquareText,
  Settings as SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { APP_NAME, APP_TAGLINE } from "@/constants";
import { cn } from "@/lib/utils";
import { AiStatusChip } from "@/components/layout/ai-status-chip";

export const NAV_ITEMS = [
  { href: "/app", label: "Overview", short: "Home", icon: LayoutDashboard },
  { href: "/app/plan", label: "My Plan", short: "Plan", icon: CalendarRange },
  { href: "/app/documents", label: "My Documents", short: "Docs", icon: Files },
  { href: "/app/tasks", label: "Tasks & Deadlines", short: "Tasks", icon: ListChecks },
  { href: "/app/assistant", label: "AI Assistant", short: "Ask", icon: MessageSquareText },
  { href: "/app/settings", label: "Settings", short: "Settings", icon: SettingsIcon },
] as const;

/** The NoticePilot mark: a sheet of paper with one line highlighted. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("h-8 w-8 shrink-0", className)}
      aria-hidden
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="#0A0E1A" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#FFFDF8" strokeOpacity="0.14" />
      <g transform="rotate(-6 16 16)">
        <rect x="9" y="6.5" width="14" height="19" rx="1.6" fill="#FFFDF8" />
        <rect x="11.4" y="10" width="9" height="1.4" rx="0.7" fill="#C9C5BA" />
        <rect x="10.8" y="13.2" width="10.4" height="3" rx="0.9" fill="#FFD43B" />
        <rect x="11.4" y="14" width="7.6" height="1.4" rx="0.7" fill="#353C4C" />
        <rect x="11.4" y="18.4" width="9" height="1.4" rx="0.7" fill="#C9C5BA" />
        <rect x="11.4" y="21.4" width="6" height="1.4" rx="0.7" fill="#C9C5BA" />
      </g>
    </svg>
  );
}

export function Logo({
  compact = false,
  tone = "dark",
}: {
  compact?: boolean;
  /** "dark" text for paper backgrounds, "light" text for ink backgrounds. */
  tone?: "dark" | "light";
}) {
  return (
    <Link
      href="/"
      className="group flex items-center gap-2.5 rounded-lg"
      aria-label={`${APP_NAME} home`}
    >
      <LogoMark className="transition-transform duration-300 ease-ink group-hover:-rotate-3" />
      {!compact && (
        <span
          className={cn(
            "font-display text-[22px] leading-none tracking-tight",
            tone === "light" ? "text-paper" : "text-ink-950",
          )}
        >
          Notice<span className="italic">Pilot</span>
        </span>
      )}
    </Link>
  );
}

function isActive(pathname: string, href: string) {
  return href === "/app" ? pathname === "/app" : pathname.startsWith(href);
}

function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="on-ink hidden w-64 shrink-0 flex-col bg-ink-950 text-paper md:sticky md:top-0 md:flex md:h-screen">
      <div className="flex h-[72px] items-center px-5">
        <Logo tone="light" />
      </div>
      <div className="mx-5 h-px bg-white/[0.08]" />
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5 scrollbar-thin" aria-label="Primary">
        {NAV_ITEMS.map((item, i) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150",
                active
                  ? "bg-hl text-ink-950"
                  : "text-ink-300 hover:bg-white/[0.06] hover:text-white",
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              {item.label}
              <span
                aria-hidden
                className={cn(
                  "ml-auto font-mono text-[10px] tabular-nums",
                  active ? "text-ink-950/60" : "text-ink-500 group-hover:text-ink-300",
                )}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 p-4">
        <AiStatusChip />
        <p className="px-1 font-display text-[15px] italic leading-snug text-ink-400">
          {APP_TAGLINE}
        </p>
      </div>
    </aside>
  );
}

function MobileHeader() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-ink-200 bg-ink-50/85 px-4 backdrop-blur-md md:hidden">
      <Logo />
      <AiStatusDot />
    </header>
  );
}

/** Compact status for the mobile header; the full chip lives in the sidebar. */
function AiStatusDot() {
  return (
    <div className="origin-right scale-90 [&>div]:border-ink-200 [&>div]:bg-white [&>div]:text-ink-700">
      <AiStatusChip />
    </div>
  );
}

function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      className="on-ink fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-white/10 bg-ink-950 pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="Primary"
    >
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-[52px] flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium transition-colors",
              active ? "text-hl" : "text-ink-400 hover:text-paper",
            )}
          >
            {active && (
              <span aria-hidden className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-hl" />
            )}
            <Icon className="h-5 w-5" aria-hidden />
            {item.short}
          </Link>
        );
      })}
    </nav>
  );
}

/** Setup ("Get Started") runs full-screen, without the app's navigation. */
function FocusedShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-ink-50">
      <header className="sticky top-0 z-30 border-b border-ink-200/70 bg-ink-50/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-ink-500 hover:text-ink-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Skip to dashboard
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 md:py-12">{children}</main>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/app/start")) return <FocusedShell>{children}</FocusedShell>;
  return (
    <div className="flex min-h-screen bg-ink-50">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 sm:px-6 md:px-10 md:py-10 md:pb-12">
          {children}
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
