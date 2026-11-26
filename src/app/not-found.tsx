import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-6 text-center">
      <p className="mb-6 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-500">
        Error 404
      </p>
      <EmptyState
        className="w-full max-w-md border-none bg-transparent"
        icon={<FileQuestion />}
        title="Page not found"
        description="The page you're looking for doesn't exist or may have moved."
        action={
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-700"
          >
            Back to home
          </Link>
        }
      />
    </div>
  );
}
