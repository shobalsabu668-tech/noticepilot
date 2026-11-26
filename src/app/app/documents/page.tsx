"use client";

import { useMemo, useState } from "react";
import { FileText, Filter, Search, X } from "lucide-react";
import { useDocuments } from "@/hooks/useStore";
import { UploadZone } from "@/components/documents/upload-zone";
import { DocumentCard } from "@/components/documents/document-card";
import { EmptyState } from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Select, Input } from "@/components/ui/input";
import { DOCUMENT_CATEGORIES, isProcessingStatus } from "@/constants";
import type { StoredDocument } from "@/types";

function initialQuery(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("q") ?? "";
}

export default function DocumentsPage() {
  const documents = useDocuments();
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [hasDeadlines, setHasDeadlines] = useState(false);
  const [hasTasks, setHasTasks] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((d) => {
      if (category !== "all" && d.category !== category) return false;
      if (status !== "all") {
        const ready = d.status === "ready";
        const processing = isProcessingStatus(d.status);
        const failed = d.status === "failed" || d.status === "cancelled";
        if (status === "ready" && !ready) return false;
        if (status === "processing" && !processing) return false;
        if (status === "failed" && !failed) return false;
      }
      if (hasDeadlines && !(d.analysis && d.analysis.dates.length > 0)) return false;
      if (hasTasks && !(d.analysis && d.analysis.tasks.length > 0)) return false;
      if (needsConfirm && !requiresConfirmation(d)) return false;
      if (q) {
        const haystack = [
          d.name,
          d.category ?? "",
          ...d.chunks.map((c) => c.text),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [documents, query, category, status, hasDeadlines, hasTasks, needsConfirm]);

  const anyFilter = category !== "all" || status !== "all" || hasDeadlines || hasTasks || needsConfirm;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[44px]">My Documents</h1>
        <p className="mt-2 text-sm text-ink-500">
          Upload, analyse and manage your academic documents.
        </p>
      </div>

      <UploadZone />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search document names, extracted text and categories"
            className="pl-9"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink-600"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <Button variant="outline" onClick={() => setShowFilters((v) => !v)}>
          <Filter className="h-4 w-4" /> Filters
          {anyFilter && <span className="ml-1 h-2 w-2 rounded-full bg-hl-deep" />}
        </Button>
      </div>

      {showFilters && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-ink-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-ink-600">
            Category
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1">
              <option value="all">All categories</option>
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-ink-600">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1">
              <option value="all">All statuses</option>
              <option value="ready">Ready</option>
              <option value="processing">Processing</option>
              <option value="failed">Failed or cancelled</option>
            </Select>
          </label>
          <div className="flex flex-col gap-2 pt-1 text-sm text-ink-700">
            <FilterCheckbox label="Has deadlines" checked={hasDeadlines} onChange={setHasDeadlines} />
            <FilterCheckbox label="Has tasks" checked={hasTasks} onChange={setHasTasks} />
            <FilterCheckbox label="Requires confirmation" checked={needsConfirm} onChange={setNeedsConfirm} />
          </div>
        </div>
      )}

      <div>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">
          {filtered.length} document{filtered.length === 1 ? "" : "s"}
        </p>
        {filtered.length === 0 ? (
          documents.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-10 w-10" />}
              title="No documents yet"
              description="Drop a PDF, Word document or image above to get started."
            />
          ) : (
            <EmptyState
              icon={<Search className="h-10 w-10" />}
              title="No matching documents"
              description="Try adjusting your search or filters."
            />
          )
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {filtered.map((d) => (
              <DocumentCard key={d.id} doc={d} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
      />
      {label}
    </label>
  );
}

function requiresConfirmation(d: StoredDocument): boolean {
  if (!d.analysis) return false;
  return (
    d.analysis.dates.some((x) => x.requiresConfirmation) ||
    d.analysis.tasks.some((t) => t.requiresConfirmation) ||
    d.analysis.attentionItems.length > 0
  );
}
