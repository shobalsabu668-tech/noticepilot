"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bot,
  Copy,
  Eraser,
  FileText,
  Send,
  Sparkles,
  TriangleAlert,
  User,
} from "lucide-react";
import type { ChatMessage, StoredDocument } from "@/types";
import { askDocuments } from "@/lib/ai/assist";
import { useAiStatus } from "@/hooks/useAiStatus";
import { uid } from "@/lib/utils";
import { deleteConversation, getConversation, putConversation } from "@/lib/storage/repositories";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";

type Message = ChatMessage;

/** Most messages kept in a saved conversation. */
const MAX_SAVED_MESSAGES = 100;

/** One saved conversation per set of documents. */
export function conversationIdFor(documents: StoredDocument[]): string {
  return `chat:${documents
    .map((d) => d.id)
    .sort()
    .join("+")}`;
}

const SUGGESTED = [
  "Explain this document in simple English.",
  "What is the final submission date?",
  "What documents do I need?",
  "Explain the eligibility requirements.",
  "What happens if I submit late?",
  "Summarise the most important instructions.",
];

/** Questions tailored to what the selected documents actually contain. */
function suggestedQuestions(documents: StoredDocument[]): string[] {
  const analyses = documents.map((d) => d.analysis).filter((a): a is NonNullable<typeof a> => Boolean(a));
  if (analyses.length === 0) return SUGGESTED;
  const out: string[] = ["Explain this document in simple English."];
  const firstDeadline = analyses
    .flatMap((a) => a.dates)
    .filter((d) => d.normalisedDate && (d.type === "deadline" || d.type === "registration" || d.type === "payment"))
    .sort((x, y) => (x.normalisedDate! < y.normalisedDate! ? -1 : 1))[0];
  out.push(firstDeadline ? `When is the ${firstDeadline.title.charAt(0).toLowerCase()}${firstDeadline.title.slice(1)}?` : "What are the key dates?");
  if (analyses.some((a) => a.tasks.length)) out.push("What do I need to do, and by when?");
  if (analyses.some((a) => a.requiredDocuments.length)) out.push("What documents do I need to bring?");
  if (analyses.some((a) => a.fees.length)) out.push("How much do I have to pay?");
  if (analyses.some((a) => a.eligibility.length)) out.push("Explain the eligibility requirements.");
  if (analyses.some((a) => a.fees.some((f) => f.lateFee) || a.attentionItems.some((x) => /penalt|late|won't be/i.test(x.title)))) {
    out.push("What happens if I submit late?");
  }
  if (analyses.some((a) => a.importantInformation.some((i) => i.category === "Contact"))) out.push("Who do I contact with questions?");
  return out.slice(0, 6);
}

export function ChatPanel({ documents }: { documents: StoredDocument[] }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const lastQuestion = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const ai = useAiStatus();

  const hasContext = documents.length > 0;
  const conversationId = useMemo(() => conversationIdFor(documents), [documents]);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;

  // Load the saved conversation for these documents.
  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    lastQuestion.current = null;
    if (!hasContext) return;
    void getConversation(conversationId)
      .then((conv) => {
        if (cancelled || !conv) return;
        const saved = conv.messages.filter((m) => !m.pending);
        setMessages(saved);
        lastQuestion.current = [...saved].reverse().find((m) => m.role === "user")?.content ?? null;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [conversationId, hasContext]);

  const save = (next: Message[]) => {
    const kept = next.filter((m) => !m.pending).slice(-MAX_SAVED_MESSAGES);
    if (kept.length === 0) return;
    const now = Date.now();
    const title = kept.find((m) => m.role === "user")?.content.slice(0, 80) ?? "Conversation";
    void putConversation({
      id: conversationId,
      title,
      documentIds: documents.map((d) => d.id),
      messages: kept,
      createdAt: kept[0]?.createdAt ?? now,
      updatedAt: now,
    }).catch(() => undefined);
  };

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || sending || !hasContext) return;
    lastQuestion.current = q;
    setInput("");
    setSending(true);

    // Earlier exchanges, so a follow-up ("and the fee for that?") makes sense.
    const history = messagesRef.current
      .filter((m) => !m.pending && !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    const now = Date.now();
    const userMsg: Message = {
      id: uid("msg"),
      role: "user",
      content: q,
      createdAt: now,
      sources: [],
    };
    const pendingId = uid("msg");
    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: pendingId,
        role: "assistant",
        content: "",
        createdAt: now,
        sources: [],
        pending: true,
      },
    ]);
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    });

    const settle = (patch: Partial<Message>) => {
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === pendingId ? { ...m, ...patch, pending: false, createdAt: Date.now() } : m));
        save(next);
        return next;
      });
    };

    try {
      const res = await askDocuments(q, documents, history);
      settle({
        content: res.answer,
        sources: res.sources,
        generalOnly: res.generalOnly,
        uncertainty: res.uncertainty,
        engine: res.engine,
        grounded: res.grounded,
        unmatchedQuotes: res.unmatchedQuotes ?? 0,
      });
    } catch (err) {
      settle({
        content: err instanceof Error ? err.message : "Request failed.",
        error: true,
      });
    } finally {
      setSending(false);
    }
  };

  const retry = () => {
    const q = lastQuestion.current;
    if (q) void send(q);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard.", "success");
    } catch {
      toast("Could not copy.", "error");
    }
  };

  const suggestions = useMemo(() => suggestedQuestions(documents), [documents]);

  return (
    <div className="flex h-full min-h-[420px] flex-col rounded-xl border border-ink-200/80 bg-white shadow-card">
      <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Bot className="h-4 w-4 text-ink-700" aria-hidden />
          Document assistant
          <span className="text-xs font-normal text-ink-400">
            · {documents.length} document{documents.length === 1 ? "" : "s"}
          </span>
        </div>
        {messages.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMessages([]);
              lastQuestion.current = null;
              void deleteConversation(conversationId).catch(() => undefined);
            }}
          >
            <Eraser className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-4 scrollbar-thin"
      >
        {messages.length === 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 rounded-lg border-l-[3px] border-hl bg-ink-50 px-3 py-2 text-sm text-ink-800">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden />
              {ai && !ai.available
                ? "Ask about your document(s). Offline, I answer by finding and quoting the matching passages."
                : "Ask me anything about your document(s). I answer only from their contents."}
            </div>
            <p className="text-xs font-medium uppercase tracking-wide text-ink-400">
              Suggested questions
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-left text-sm text-ink-700 transition-colors duration-150 hover:border-ink-900 hover:bg-hl/20 hover:text-ink-950"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <MessageBubble
              key={m.id}
              message={m}
              onCopy={copy}
              onRetry={retry}
            />
          ))
        )}
      </div>

      <div className="border-t border-ink-100 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="flex items-end gap-2"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder={hasContext ? "Ask about your document…" : "Upload a document to ask questions"}
            disabled={!hasContext}
            rows={1}
            className="max-h-32 flex-1 resize-none rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm shadow-soft focus:border-ink-900 focus:outline-none focus:ring-[3px] focus:ring-hl/50 disabled:bg-ink-50"
          />
          <Button type="submit" size="icon" loading={sending} disabled={!input.trim() || !hasContext} aria-label="Send question">
            {!sending && <Send className="h-4 w-4" />}
          </Button>
        </form>
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  onCopy,
  onRetry,
}: {
  message: Message;
  onCopy: (text: string) => void;
  onRetry: () => void;
}) {
  const isUser = message.role === "user";
  return (
    <div className={cn("flex gap-2.5", isUser && "flex-row-reverse")}>
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
          isUser ? "bg-ink-900 text-white" : "bg-hl text-ink-950",
        )}
      >
        {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </span>
      <div className={cn("max-w-[85%] space-y-2", isUser && "text-right")}>
        <div
          className={cn(
            "inline-block rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
            isUser
              ? "rounded-tr-sm bg-ink-900 text-white"
              : "rounded-tl-sm border border-ink-200 bg-paper-50 text-ink-900",
          )}
        >
          {message.pending ? (
            <span className="flex items-center gap-1.5 text-ink-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-400" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-400 [animation-delay:120ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-400 [animation-delay:240ms]" />
            </span>
          ) : (
            <span className="whitespace-pre-wrap">{message.content}</span>
          )}
        </div>

        {!isUser && message.error && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100"
          >
            Retry
          </button>
        )}

        {!isUser && !message.pending && !message.error && message.engine === "offline" && (
          <p className="text-[11px] text-ink-400">Offline answer · built from quoted passages</p>
        )}
        {!isUser && !message.pending && message.generalOnly && (
          <p className="text-[11px] italic text-ink-400">
            Includes general information outside your document.
          </p>
        )}
        {!isUser && !message.pending && message.uncertainty && !message.error && (
          <p className="text-xs text-amber-600">{message.uncertainty}</p>
        )}
        {!isUser &&
          !message.pending &&
          !message.error &&
          message.engine === "ai" &&
          message.grounded === false &&
          !message.generalOnly && (
            <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-left text-xs text-amber-700">
              <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              This answer couldn&apos;t be matched to a passage in your document. Check the source before relying on it.
            </p>
          )}
        {!isUser && !message.pending && !message.error && message.grounded && (message.unmatchedQuotes ?? 0) > 0 && (
          <p className="text-[11px] text-ink-400">
            {message.unmatchedQuotes} quoted passage{message.unmatchedQuotes === 1 ? "" : "s"} couldn&apos;t be found in
            the document and {message.unmatchedQuotes === 1 ? "was" : "were"} left out.
          </p>
        )}

        {!isUser && message.sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {message.sources.map((s, i) => (
              <Link
                key={i}
                href={`/app/documents/${s.documentId}?tab=source${s.page ? `&page=${s.page}` : ""}`}
                className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-1 font-mono text-[11.5px] text-ink-700 transition-colors duration-150 hover:border-ink-900 hover:bg-hl/25 hover:text-ink-950"
                title={s.quote}
              >
                <FileText className="h-3 w-3 text-ink-400" aria-hidden />
                {s.documentName}
                {s.page ? ` · p.${s.page}` : s.section ? ` · ${s.section}` : ""}
              </Link>
            ))}
          </div>
        )}

        {!isUser && !message.pending && !message.error && (
          <button
            type="button"
            onClick={() => onCopy(message.content)}
            className="inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-ink-600"
          >
            <Copy className="h-3 w-3" /> Copy
          </button>
        )}
      </div>
    </div>
  );
}
