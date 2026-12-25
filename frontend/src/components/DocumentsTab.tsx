"use client";

import { useState } from "react";
import { Archive, FileText, RotateCcw, Trash2, UploadCloud } from "lucide-react";
import type { DocumentSummary, UserRole } from "@/lib/types";

interface DocumentsTabProps {
  documents: DocumentSummary[];
  documentBusy: boolean;
  documentMessage: string | null;
  userRole: UserRole;
  onUpload: (file: File, options?: { replaceId?: string | number; effectiveDate?: string }) => Promise<void>;
  onOpenDocument: (slug: string) => Promise<void>;
  onArchiveDocument: (id: string | number, archived: boolean) => Promise<void>;
  onDeleteDocument: (id: string | number) => Promise<void>;
}

export function DocumentsTab({
  documents,
  documentBusy,
  documentMessage,
  userRole,
  onUpload,
  onOpenDocument,
  onArchiveDocument,
  onDeleteDocument,
}: DocumentsTabProps) {
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const isAdmin = userRole === "admin";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Documentos y Versionado RAG
          </h2>
          <p className="text-xs text-zinc-400">
            Al reemplazar un PDF, la versión anterior queda archivada y el asistente consulta solo la versión vigente.
          </p>
        </div>
        {isAdmin && (
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <span>Fecha de vigencia:</span>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1 text-xs text-white"
            />
          </label>
        )}
      </div>

      {isAdmin ? (
        <label
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const file = event.dataTransfer.files?.[0];
            if (file && !documentBusy) void onUpload(file, { effectiveDate });
          }}
          className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500/40 bg-surface p-5 text-sm text-cyan-200 transition hover:bg-elevated"
        >
          <UploadCloud className="h-5 w-5 text-cyan-400" />
          <span>
            {documentBusy
              ? "Extrayendo texto por página, fragmentando e indexando…"
              : "Subir PDF de política o guía (solo PDF, máximo 10 MB)"}
          </span>
          <input
            className="sr-only"
            type="file"
            accept="application/pdf,.pdf"
            disabled={documentBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void onUpload(file, { effectiveDate });
              event.currentTarget.value = "";
            }}
          />
        </label>
      ) : (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          Modo lectura (rol <strong>agent</strong>). Solo los usuarios con rol <strong>admin</strong> pueden subir, reemplazar, archivar o eliminar documentos.
        </div>
      )}

      {documentMessage && (
        <p role="status" className="rounded-lg border border-borderSubtle bg-elevated px-3 py-2 text-xs text-cyan-200">
          {documentMessage}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {documents.map((doc) => (
          <div
            key={String(doc.id || doc.slug)}
            className={`flex items-start gap-3 rounded-xl border bg-surface p-4 text-left ${
              doc.status === "archivado" ? "border-zinc-700/60 opacity-70" : "border-borderSubtle"
            }`}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-white">{doc.title}</h3>
                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                  v{doc.version_number ?? 1}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-zinc-400">
                <span className="rounded bg-elevated px-2 py-0.5">{doc.category}</span>
                <span
                  className={`rounded px-2 py-0.5 font-semibold uppercase ${
                    doc.status === "listo"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : doc.status === "error"
                      ? "bg-rose-500/15 text-rose-300"
                      : doc.status === "archivado"
                      ? "bg-zinc-700/50 text-zinc-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {doc.status}
                </span>
                <span className="rounded bg-elevated px-2 py-0.5">{doc.page_count} pág.</span>
                {doc.storage_backend && (
                  <span className="rounded bg-elevated px-2 py-0.5">{doc.storage_backend}</span>
                )}
              </div>
              <p className="mt-1 text-[10px] text-zinc-500">
                Vigencia: {doc.effective_date ?? "—"} · Actualizado:{" "}
                {doc.updated_at ? new Date(doc.updated_at).toLocaleDateString("es-PE") : "—"}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => void onOpenDocument(doc.slug)}
                  className="font-medium text-cyan-300 hover:underline"
                >
                  Ver Markdown
                </button>
                {isAdmin && (
                  <>
                    <label className="cursor-pointer font-medium text-zinc-300 hover:text-white hover:underline">
                      Reemplazar PDF
                      <input
                        className="sr-only"
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void onUpload(f, { replaceId: doc.id, effectiveDate });
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void onArchiveDocument(doc.id, doc.status !== "archivado")}
                      className="inline-flex items-center gap-1 font-medium text-amber-300 hover:underline"
                    >
                      {doc.status === "archivado" ? (
                        <><RotateCcw className="h-3 w-3" /> Reactivar</>
                      ) : (
                        <><Archive className="h-3 w-3" /> Archivar</>
                      )}
                    </button>
                    {!doc.is_demo && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-rose-300 hover:underline"
                        onClick={() => {
                          if (window.confirm(`¿Eliminar definitivamente "${doc.title}" y todas sus versiones?`)) {
                            void onDeleteDocument(doc.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3 w-3" /> Eliminar
                      </button>
                    )}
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
