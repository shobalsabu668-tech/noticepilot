"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  GitCompareArrows,
  MessageSquareText,
  TriangleAlert,
} from "lucide-react";
import type { DocumentConflict } from "@/types";
import { useDocuments } from "@/hooks/useStore";
import { compareSelected } from "@/lib/ai/assist";
import { ChatPanel } from "@/components/assistant/chat-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { SourceCitation } from "@/components/ui/domain";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export default function AssistantPage() {
  const documents = useDocuments();
  const { toast } = useToast();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [comparing, setComparing] = useState(false);
  const [conflicts, setConflicts] = useState<DocumentConflict[]>([]);
  const [comparedFor, setComparedFor] = useState<string>("");

  const ready = useMemo(() => documents.filter((d) => d.chunks.length > 0), [documents]);

  const selected = useMemo(
    () => ready.filter((d) => selectedIds.has(d.id)),
    [ready, selectedIds],
  );

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConflicts([]);
  };

  const selectAll = () => {
    if (selectedIds.size === ready.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(ready.map((d) => d.id)));
    setConflicts([]);
  };

  const compare = async () => {
    if (selected.length < 2) {
      toast("Select at least two documents to compare.", "info");
      return;
    }
    setComparing(true);
    try {
      const result = await compareSelected(selected);
      setConflicts(result.conflicts);
      setComparedFor(selected.map((d) => d.id).join("|"));
      if (result.note) toast(result.note, "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Comparison failed.", "error");
    } finally {
      setComparing(false);
    }
  };

  if (ready.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader />
        <EmptyState
          icon={<MessageSquareText className="h-10 w-10" />}
          title="No documents to ask about"
          description="Upload a document first, then ask questions grounded in its contents."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader />

      <Card className="p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[22px] font-normal leading-none text-ink-950">Chat context</h2>
          <button
            type="button"
            onClick={selectAll}
            className="text-xs font-medium text-brand-600 hover:text-brand-700"
          >
            {selectedIds.size === ready.length ? "Deselect all" : "Select all"}
          </button>
        </div>
        <p className="mt-1 text-xs text-ink-500">
          Choose which documents the assistant should use. {selected.length} selected.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {ready.map((d) => {
            const active = selectedIds.has(d.id);
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => toggle(d.id)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-ink-950 bg-ink-950 text-white"
                    : "border-ink-200 bg-white text-ink-700 hover:border-ink-900",
                )}
              >
                {d.name}
              </button>
            );
          })}
        </div>
      </Card>

      {selected.length > 0 ? (
        <ChatPanel documents={selected} />
      ) : (
        <EmptyState
          icon={<MessageSquareText className="h-10 w-10" />}
          title="Select documents to start"
          description="Pick one or more documents above to ask questions about them."
        />
      )}

      {selected.length >= 2 && (
        <Card className="p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
                <GitCompareArrows className="h-4 w-4 text-brand-600" aria-hidden />
                Cross-document comparison
              </h2>
              <p className="mt-0.5 text-xs text-ink-500">
                Detect conflicting deadlines, changed instructions and superseding notices.
              </p>
            </div>
            <Button variant="outline" onClick={compare} loading={comparing}>
              <GitCompareArrows className="h-4 w-4" /> Compare selected
            </Button>
          </div>

          {conflicts.length === 0 && comparedFor && !comparing && (
            <p className="mt-3 text-sm text-ink-500">
              No conflicts were detected between these documents.
            </p>
          )}

          {conflicts.length > 0 && (
            <div className="mt-4 space-y-3">
              {conflicts.map((c) => (
                <ConflictCard key={c.id} conflict={c} />
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function PageHeader() {
  return (
    <div>
      <h1 className="font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[44px]">AI Assistant</h1>
      <p className="mt-2 text-sm text-ink-500">
        Ask questions about your documents and compare them for conflicts.
      </p>
    </div>
  );
}

function ConflictCard({ conflict }: { conflict: DocumentConflict }) {
  return (
    <div className="rounded-xl border border-dashed border-amber-500/70 bg-amber-50/50 p-4">
      <div className="flex items-center gap-2">
        <TriangleAlert className="h-4 w-4 text-amber-600" aria-hidden />
        <h3 className="text-sm font-semibold text-ink-900">{conflict.title}</h3>
      </div>
      {conflict.description && (
        <p className="mt-1 text-sm text-ink-600">{conflict.description}</p>
      )}
      <ul className="mt-3 space-y-2">
        {conflict.items.map((item, i) => (
          <li key={i} className="rounded-lg border border-ink-100 bg-white p-3">
            <p className="text-sm font-medium text-ink-800">
              <Link href={`/app/documents/${item.documentId}`} className="hover:text-brand-700">
                {item.documentName}
              </Link>
            </p>
            <p className="mt-0.5 text-sm text-ink-600">{item.claim}</p>
            {item.source.quote && (
              <div className="mt-2">
                <SourceCitation source={item.source} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {conflict.supersededByDocumentId && (
        <p className="mt-3 text-xs text-ink-500">
          <Link href={`/app/documents/${conflict.supersededByDocumentId}`} className="font-medium text-brand-600 hover:underline">
            One document explicitly supersedes another
          </Link>
          {conflict.supersededByQuote ? `: “${conflict.supersededByQuote}”` : "."}
        </p>
      )}
    </div>
  );
}
