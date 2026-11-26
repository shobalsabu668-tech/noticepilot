import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";
import { PilotCursor } from "@/components/cursor/pilot-cursor";

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "NoticePilot — Your academic documents, finally under control",
    template: "%s · NoticePilot",
  },
  description:
    "Upload college notices, syllabuses and assignment instructions. Let AI turn complicated documents into clear answers, important deadlines and actionable tasks.",
  applicationName: "NoticePilot",
  keywords: [
    "AI document assistant",
    "student productivity",
    "document question answering",
    "deadline extraction",
  ],
};

export const viewport: Viewport = {
  themeColor: "#0a0e1a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${display.variable} ${mono.variable}`}
    >
      <body className="min-h-screen">
        <ToastProvider>{children}</ToastProvider>
        <PilotCursor />
      </body>
    </html>
  );
}
