"use client";

import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-6 text-center">
      <EmptyState
        className="w-full max-w-md border-none bg-transparent"
        icon={<TriangleAlert className="text-amber-700" />}
        title="Something went wrong"
        description="An unexpected error occurred. Please try again."
        action={
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-700"
          >
            Try again
          </button>
        }
      />
    </div>
  );
}
