"use client";

import { FileText, X } from "lucide-react";
import type { DocumentDetail } from "@/lib/types";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface DocumentModalProps {
  doc: DocumentDetail | null;
  highlightSection?: string;
  loading: boolean;
  onClose: () => void;
}

export function DocumentModal({
  doc,
  highlightSection,
  loading,
  onClose,
}: DocumentModalProps) {
  if (!doc && !loading) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-borderSubtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-borderSubtle bg-elevated px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                {loading ? "Cargando documento..." : doc?.title}
              </h3>
              {highlightSection && (
                <p className="text-xs text-cyan-300">
                  Sección citada: {highlightSection}
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            aria-label="Cerrar documento"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 text-sm leading-relaxed text-zinc-300">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 w-3/4 rounded bg-zinc-800" />
              <div className="h-4 w-full rounded bg-zinc-800" />
              <div className="h-4 w-5/6 rounded bg-zinc-800" />
            </div>
          ) : (
            doc && (
              <MarkdownRenderer
                content={doc.content}
                highlightSection={highlightSection}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}
