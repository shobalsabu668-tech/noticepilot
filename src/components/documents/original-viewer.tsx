"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileX } from "lucide-react";
import type { StoredDocument, StoredFile } from "@/types";
import { getOriginalFile } from "@/lib/storage/repositories";
import { fileExtension } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * The original uploaded file, so a citation can be checked against the real
 * page rather than only the extracted text. PDF pages are drawn with pdf.js
 * (works on phones, which have no inline PDF viewer); images are shown as is;
 * Word and text files can be downloaded.
 */
export function OriginalViewer({ doc, page }: { doc: StoredDocument; page: number | null }) {
  const [file, setFile] = useState<StoredFile | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getOriginalFile(doc.id)
      .then((f) => !cancelled && setFile(f ?? null))
      .catch(() => !cancelled && setFile(null));
    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  if (file === undefined) {
    return <p className="py-6 text-sm text-ink-500">Loading the original file…</p>;
  }
  if (file === null) {
    return (
      <div className="flex items-start gap-3 py-4 text-sm text-ink-600">
        <FileX className="mt-0.5 h-5 w-5 shrink-0 text-ink-400" aria-hidden />
        <p>
          {doc.isDemo
            ? "The sample notice has no original file; its text is shown under Extracted text."
            : "The original file isn't stored for this document. Documents uploaded before this version, or when the browser was out of storage space, keep only their extracted text. Upload the file again to keep the original."}
        </p>
      </div>
    );
  }

  const ext = fileExtension(file.name);
  if (ext === "pdf") return <PdfPages file={file} initialPage={page ?? 1} />;
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) return <ImageOriginal file={file} />;
  return <DownloadOriginal file={file} />;
}

function useObjectUrl(blob: Blob): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function ImageOriginal({ file }: { file: StoredFile }) {
  const url = useObjectUrl(file.blob);
  if (!url) return null;
  return (
    <div className="space-y-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not an optimisable asset */}
      <img src={url} alt={`Original: ${file.name}`} className="mx-auto max-h-[75vh] w-auto rounded-lg border border-ink-200" />
      <DownloadOriginal file={file} />
    </div>
  );
}

function DownloadOriginal({ file }: { file: StoredFile }) {
  const url = useObjectUrl(file.blob);
  return (
    <a
      href={url ?? undefined}
      download={file.name}
      className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-sm font-medium text-ink-700 hover:border-ink-900"
    >
      <Download className="h-4 w-4" aria-hidden /> Download the original ({file.name})
    </a>
  );
}

type PdfDoc = Awaited<ReturnType<Awaited<ReturnType<typeof import("@/lib/documents/extractors").loadPdfjs>>["getDocument"]>["promise"]>;

function PdfPages({ file, initialPage }: { file: StoredFile; initialPage: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PdfDoc | null>(null);
  const [page, setPage] = useState(initialPage);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setPage(initialPage), [initialPage]);

  useEffect(() => {
    let cancelled = false;
    let loaded: PdfDoc | null = null;
    void (async () => {
      try {
        const { loadPdfjs } = await import("@/lib/documents/extractors");
        const pdfjs = await loadPdfjs();
        loaded = await pdfjs.getDocument({ data: await file.blob.arrayBuffer() }).promise;
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        setPdf(loaded);
      } catch {
        if (!cancelled) setError("This PDF couldn't be displayed. You can still download it.");
      }
    })();
    return () => {
      cancelled = true;
      void loaded?.destroy().catch(() => undefined);
    };
  }, [file]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    void (async () => {
      const n = Math.min(Math.max(1, page), pdf.numPages);
      const p = await pdf.getPage(n);
      if (cancelled || !canvasRef.current) return;
      const width = boxRef.current?.clientWidth || 800;
      const base = p.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: (width / base.width) * ratio });
      const canvas = canvasRef.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${viewport.width / ratio}px`;
      canvas.style.height = `${viewport.height / ratio}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      task = p.render({ canvasContext: ctx, viewport });
      await task.promise.catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page]);

  if (error) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-600">{error}</p>
        <DownloadOriginal file={file} />
      </div>
    );
  }

  const total = pdf?.numPages ?? 0;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={!pdf || page <= 1} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[90px] text-center font-mono text-xs text-ink-600">
            {pdf ? `Page ${Math.min(page, total)} of ${total}` : "Loading…"}
          </span>
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(total, p + 1))} disabled={!pdf || page >= total} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <DownloadOriginal file={file} />
      </div>
      <div ref={boxRef} className="overflow-hidden rounded-lg border border-ink-200 bg-white">
        <canvas ref={canvasRef} aria-label={`Page ${page} of the original PDF`} role="img" />
      </div>
    </div>
  );
}
