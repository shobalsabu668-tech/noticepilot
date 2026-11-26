"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { seedDemoData } from "@/lib/demo/seedAction";
import { DEMO_DOCUMENT_ID } from "@/lib/demo/seed";

/** "Explore Demo": load the sample notice and open it, already analysed. */
export default function DemoPage() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    seedDemoData()
      .then(() => {
        if (alive) router.replace(`/app/documents/${DEMO_DOCUMENT_ID}`);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [router]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <span aria-hidden className="relative h-10 w-10">
        <span className="absolute inset-0 animate-ping rounded-full bg-hl/40" />
        <span className="absolute inset-2 rounded-full bg-hl-deep" />
      </span>
      <p className="font-display text-[26px] text-ink-950">
        {failed ? "The sample couldn't be loaded." : "Opening the sample notice…"}
      </p>
      {failed && <p className="text-sm text-ink-500">Your browser may be blocking local storage for this site.</p>}
    </div>
  );
}
