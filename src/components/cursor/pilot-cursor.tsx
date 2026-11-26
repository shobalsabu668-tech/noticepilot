"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CURSOR_MEDIA, CURSOR_PREF_EVENT, CURSOR_PREF_KEY, cursorStatus } from "@/lib/fx/cursorPref";
import type { CursorMode } from "./flight";
import type { PilotEngine } from "./pilot-engine";

/**
 * The paper-plane cursor: a 3D plane folded from a notice that flies after the pointer, lands
 * on buttons and loops the loop when you tick something off. It runs for mouse and trackpad
 * users only, and never when the system asks for reduced motion or forced colours.
 * The engine is loaded on demand, so touch devices never download it.
 */
export function PilotCursor() {
  const pathname = usePathname();
  const mode: CursorMode = pathname === "/" ? "playful" : "calm";
  const [enabled, setEnabled] = useState(false);
  const engineRef = useRef<PilotEngine | null>(null);
  const modeRef = useRef(mode);

  useEffect(() => {
    const update = () => setEnabled(cursorStatus() === "on");
    update();
    const queries = Object.values(CURSOR_MEDIA).map((q) => window.matchMedia(q));
    for (const q of queries) q.addEventListener("change", update);
    const onStorage = (e: StorageEvent) => {
      if (e.key === CURSOR_PREF_KEY) update();
    };
    window.addEventListener(CURSOR_PREF_EVENT, update);
    window.addEventListener("storage", onStorage);
    return () => {
      for (const q of queries) q.removeEventListener("change", update);
      window.removeEventListener(CURSOR_PREF_EVENT, update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let engine: PilotEngine | null = null;
    import("./pilot-engine")
      .then(({ PilotEngine }) => {
        if (cancelled) return;
        engine = PilotEngine.create(modeRef.current);
        engineRef.current = engine;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      engine?.destroy();
      engineRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    modeRef.current = mode;
    engineRef.current?.setMode(mode);
  }, [mode]);

  return null;
}
