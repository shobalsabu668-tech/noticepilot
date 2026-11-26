import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  FileSearch,
  FileText,
  Files,
  ListChecks,
  MessageSquareText,
  Quote,
  ScanSearch,
  TriangleAlert,
} from "lucide-react";
import { APP_TAGLINE } from "@/constants";
import { Logo } from "@/components/layout/app-shell";
import { ScrollStory } from "@/components/landing/scroll-story";

export default function LandingPage() {
  return (
    <div className="np-landing min-h-screen bg-ink-50 text-ink-900">
      <Header />
      <main>
        <ScrollStory />
        <Problem />
        <Features />
        <Benefits />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}

function Header() {
  return (
    <header className="on-ink fixed inset-x-0 top-0 z-40 border-b border-white/[0.08] bg-ink-950/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Logo tone="light" />
        <nav className="hidden items-center gap-1 sm:flex" aria-label="Product">
          {(
            [
              ["/app", "Overview"],
              ["/app/documents", "Documents"],
              ["/app/tasks", "Tasks"],
            ] as const
          ).map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className="hl-underline rounded-md px-3 py-2 text-sm font-medium text-paper/70 transition-colors hover:text-paper"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/app/demo"
            data-magnetic
            className="hidden rounded-lg px-3 py-2 text-sm font-medium text-paper/80 transition-colors hover:text-paper sm:inline-flex"
          >
            Explore Demo
          </Link>
          <Link
            href="/app/start"
            data-magnetic
            className="rounded-lg bg-paper px-4 py-2 text-sm font-semibold text-ink-950 transition-colors duration-200 hover:bg-hl"
          >
            Get Started
          </Link>
        </div>
      </div>
    </header>
  );
}

function Eyebrow({ children, onInk = false }: { children: React.ReactNode; onInk?: boolean }) {
  return (
    <p
      className={
        onInk
          ? "font-mono text-[10.5px] uppercase tracking-[0.2em] text-hl/90"
          : "font-mono text-[10.5px] uppercase tracking-[0.2em] text-ink-500"
      }
    >
      {children}
    </p>
  );
}

function Problem() {
  const items = [
    { icon: Files, text: "Long academic circulars that bury what matters" },
    { icon: TriangleAlert, text: "Confusing instructions and eligibility rules" },
    { icon: Clock, text: "Multiple deadlines you forget to track" },
    { icon: FileSearch, text: "Important information hidden inside PDFs" },
  ];
  return (
    <section className="on-ink relative border-t border-white/[0.06] bg-ink-950 py-24 text-paper sm:py-32">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div>
          <Eyebrow onInk>The problem</Eyebrow>
          <h2 className="mt-4 font-display text-[clamp(2.4rem,5vw,4.2rem)] font-normal leading-[1] tracking-tight">
            Academic documents are <span className="italic text-paper/60">a mess.</span>
          </h2>
          <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-paper/65">
            Students are flooded with notices, timetables and briefs — yet the details that
            matter stay buried in long, badly formatted PDFs.
          </p>
        </div>
        <ol className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {items.map((item, i) => (
            <li key={item.text} className="group flex items-center gap-5 py-5">
              <span className="font-mono text-[12px] text-paper/35">{String(i + 1).padStart(2, "0")}</span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-paper/70 transition-colors duration-200 group-hover:border-hl/40 group-hover:text-hl">
                <item.icon className="h-[18px] w-[18px]" aria-hidden />
              </span>
              <p className="text-[16px] leading-snug text-paper/85">{item.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Features() {
  const features = [
    { icon: ScanSearch, title: "Smart document analysis", text: "Structured summaries, key info and requirements in seconds." },
    { icon: CalendarClock, title: "Deadline extraction", text: "Every date is classified and normalised — never guessed." },
    { icon: MessageSquareText, title: "AI document chat", text: "Ask questions and get grounded answers." },
    { icon: ListChecks, title: "Automatic task generation", text: "Instructions become checklists you can edit." },
    { icon: Quote, title: "Source-backed answers", text: "Every claim cites its exact page and quotation." },
    { icon: CalendarPlus, title: "Calendar export", text: "Send deadlines to any calendar as an .ics file." },
  ];
  return (
    <section className="relative bg-ink-50 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <Eyebrow>Core features</Eyebrow>
            <h2 className="mt-4 font-display text-[clamp(2.3rem,4.6vw,3.8rem)] font-normal leading-[1.02] tracking-tight text-ink-950">
              Built to turn documents into <span className="hl-mark italic">action</span>.
            </h2>
          </div>
          <p className="max-w-sm text-[16px] leading-relaxed text-ink-600">
            Everything you need to stop searching and start doing.
          </p>
        </div>
        <ul className="mt-14 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f, i) => (
            <li
              key={f.title}
              className="group relative overflow-hidden rounded-xl border border-ink-200 bg-white p-6 shadow-card transition-[transform,box-shadow,border-color] duration-300 ease-ink hover:-translate-y-1 hover:rotate-[-0.4deg] hover:border-ink-300 hover:shadow-pop"
            >
              {/* Index-card rules. */}
              <span aria-hidden className="absolute inset-x-0 top-[62px] h-px bg-rose-300/40" />
              <div className="relative flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-950 text-hl">
                  <f.icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="font-mono text-[11px] text-ink-400">{String(i + 1).padStart(2, "0")}</span>
              </div>
              <h3 className="relative mt-8 font-display text-[25px] font-normal leading-tight text-ink-950">
                <span className="hl-underline">{f.title}</span>
              </h3>
              {/* Written on ruled lines, like an index card. */}
              <p className="relative mt-2 min-h-[56px] bg-[repeating-linear-gradient(180deg,transparent_0,transparent_27px,rgba(37,71,235,0.10)_27px,rgba(37,71,235,0.10)_28px)] text-[15px] leading-[28px] text-ink-600">
                {f.text}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Benefits() {
  const benefits = [
    { icon: Clock, title: "Save hours", text: "Skip re-reading the same document to find one date." },
    { icon: CheckCircle2, title: "Never miss a deadline", text: "All your deadlines, tasks and reminders in one dashboard." },
    { icon: FileText, title: "Understand requirements", text: "Eligibility and instructions explained in plain language." },
  ];
  return (
    <section className="border-t border-ink-200 bg-ink-50 pb-24 pt-20 sm:pb-32">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="max-w-2xl">
          <Eyebrow>Benefits</Eyebrow>
          <h2 className="mt-4 font-display text-[clamp(2.3rem,4.6vw,3.8rem)] font-normal leading-[1.02] tracking-tight text-ink-950">
            Less searching, more doing.
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed text-ink-600">
            NoticePilot gives you back the time you used to spend deciphering documents.
          </p>
        </div>
        <div className="mt-14 grid grid-cols-1 gap-10 border-t border-ink-200 pt-10 md:grid-cols-3 md:gap-8">
          {benefits.map((b) => (
            <div key={b.title} className="group">
              <b.icon className="h-6 w-6 text-ink-950 transition-transform duration-300 ease-ink group-hover:-rotate-6" aria-hidden />
              <h3 className="mt-5 font-display text-[30px] font-normal leading-tight text-ink-950">{b.title}</h3>
              <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-ink-600">{b.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="bg-ink-50 px-4 pb-20 sm:px-6">
      <div className="on-ink relative mx-auto max-w-6xl overflow-hidden rounded-[28px] bg-ink-950 px-6 py-20 text-center text-paper sm:py-24">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(70%_90%_at_50%_0%,rgba(255,212,59,0.14),transparent_70%)]"
        />
        {/* A small stack of paper, squared away. */}
        <div aria-hidden className="relative mx-auto mb-10 h-20 w-16">
          <span className="absolute inset-0 -rotate-[10deg] rounded-[5px] bg-paper-200/80" />
          <span className="absolute inset-0 rotate-[6deg] rounded-[5px] bg-paper-100" />
          <span className="absolute inset-0 flex flex-col gap-1.5 rounded-[5px] bg-paper px-2.5 pt-3">
            <span className="h-1 w-8 rounded-full bg-ink-300" />
            <span className="h-1.5 w-9 rounded-full bg-hl" />
            <span className="h-1 w-6 rounded-full bg-ink-200" />
            <span className="h-1 w-9 rounded-full bg-ink-200" />
          </span>
        </div>
        <h2 className="relative mx-auto max-w-3xl font-display text-[clamp(2.2rem,5vw,4.2rem)] font-normal leading-[1.02] tracking-tight">
          Stop searching through documents.
          <br />
          <span className="italic text-hl">Start getting things done.</span>
        </h2>
        <p className="relative mx-auto mt-5 max-w-xl font-display text-[19px] italic text-paper/60">
          {APP_TAGLINE}
        </p>
        <div className="relative mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/app/start"
            data-magnetic
            className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-hl px-7 text-[15px] font-semibold text-ink-950 transition-transform duration-200 ease-ink hover:-translate-y-0.5"
          >
            Get Started
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <Link
            href="/app/demo"
            data-magnetic
            className="inline-flex h-12 items-center justify-center rounded-xl border border-white/20 px-7 text-[15px] font-medium text-paper transition-colors duration-200 hover:border-white/50"
          >
            Explore Demo
          </Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="on-ink border-t border-white/[0.06] bg-ink-950 py-10 text-paper">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 sm:flex-row sm:px-6">
        <div className="flex items-center gap-3 text-sm text-paper/60">
          <Logo tone="light" />
          <span className="text-paper/25">·</span>
          <span className="font-display text-[16px] italic">{APP_TAGLINE}</span>
        </div>
        <p className="max-w-sm text-center text-xs leading-relaxed text-paper/45 sm:text-right">
          Your documents are processed locally in your browser. See Settings for privacy details.
        </p>
      </div>
    </footer>
  );
}
