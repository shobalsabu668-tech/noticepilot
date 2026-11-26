"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { useDocuments } from "@/hooks/useStore";
import { DocumentWorkspace } from "@/components/workspace/document-workspace";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";

export default function DocumentPage() {
  const params = useParams<{ id: string }>();
  const documents = useDocuments();
  const doc = documents.find((d) => d.id === params?.id);

  // Right after an upload the page can open before the new record is saved,
  // so wait briefly before declaring the document missing.
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    setGraceOver(false);
    const timer = setTimeout(() => setGraceOver(true), 2000);
    return () => clearTimeout(timer);
  }, [params?.id]);

  if (documents.length === 0 || (!doc && !graceOver)) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!doc) {
    return (
      <EmptyState
        icon={<FileQuestion className="h-10 w-10" />}
        title="Document not found"
        description="It may have been removed."
        action={
          <Link
            href="/app/documents"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
          >
            Back to documents
          </Link>
        }
      />
    );
  }

  return <DocumentWorkspace doc={doc} />;
}
