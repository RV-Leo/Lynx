"use client";

import { FileText } from "lucide-react";
import type { DocumentSummary } from "@/lib/types";

interface DocumentsTabProps {
  documents: DocumentSummary[];
  documentBusy: boolean;
  documentMessage: string | null;
  onUpload: (file: File, replaceId?: number) => Promise<void>;
  onOpenDocument: (slug: string) => Promise<void>;
  onDeleteDocument: (id: number) => Promise<void>;
}

export function DocumentsTab({
  documents,
  documentBusy,
  documentMessage,
  onUpload,
  onOpenDocument,
  onDeleteDocument,
}: DocumentsTabProps) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-white">
          Documentos de Demostración
        </h2>
        <p className="text-xs text-zinc-400">
          Contenido ficticio indexado para consultas de políticas y procedimientos.
        </p>
      </div>

      <label
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file && !documentBusy) void onUpload(file);
        }}
        className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-cyan-500/40 bg-surface p-5 text-sm text-cyan-200 transition hover:bg-elevated"
      >
        {documentBusy
          ? "Indexando documento…"
          : "＋ Agregar archivo PDF: seleccionar o arrastrar aquí (máximo 10 MB)"}
        <input
          className="sr-only"
          type="file"
          accept="application/pdf,.pdf"
          disabled={documentBusy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void onUpload(file);
            event.currentTarget.value = "";
          }}
        />
      </label>

      {documentMessage && (
        <p role="status" className="text-xs text-zinc-300">
          {documentMessage}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {documents.map((doc) => (
          <div
            key={doc.slug}
            className="flex items-start gap-3 rounded-xl border border-borderSubtle bg-surface p-4 text-left"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-medium text-white">{doc.title}</h3>
              <span className="mt-1 inline-block rounded bg-elevated px-2 py-0.5 text-[11px] text-zinc-400">
                {doc.category} · {doc.status} · {doc.page_count} pág.
              </span>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void onOpenDocument(doc.slug)}
                  className="text-xs font-medium text-cyan-300 hover:underline"
                >
                  Ver
                </button>
                {!doc.is_demo && (
                  <>
                    <label className="cursor-pointer text-xs font-medium text-zinc-300 hover:underline">
                      Reemplazar
                      <input
                        className="sr-only"
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void onUpload(f, doc.id);
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="text-xs font-medium text-rose-300 hover:underline"
                      onClick={() => {
                        if (window.confirm("¿Eliminar este documento?")) {
                          void onDeleteDocument(doc.id);
                        }
                      }}
                    >
                      Eliminar
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
