"use client";

import { useEffect, useState } from "react";
import { Inbox, MessageSquare } from "lucide-react";
import { fetchClaims, fetchConversationMessages, updateClaimStatus } from "@/lib/api";
import type { ClaimRecord } from "@/lib/types";

export function ClaimsTab() {
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [typeFilter, setTypeFilter] = useState("todos");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [selected, setSelected] = useState<ClaimRecord | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string | number; role: string; content: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadClaims(t = typeFilter, s = statusFilter) {
    setError(null);
    try {
      const list = await fetchClaims({ type: t, status: s });
      setClaims(list);
      if (list.length > 0 && !selected) {
        void selectClaim(list[0]);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    void loadClaims("todos", "todos");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function selectClaim(claim: ClaimRecord) {
    setSelected(claim);
    if (claim.session_id) {
      try {
        const res = await fetchConversationMessages(claim.session_id);
        setMessages(res.messages);
      } catch {
        setMessages([]);
      }
    } else {
      setMessages([]);
    }
  }

  async function handleStatusChange(claimId: string, nextStatus: ClaimRecord["status"]) {
    try {
      const updated = await updateClaimStatus(claimId, nextStatus);
      setClaims((prev) => prev.map((c) => (c.id === claimId ? { ...c, status: updated.status } : c)));
      if (selected?.id === claimId) setSelected({ ...selected, status: updated.status });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Reclamos y Tickets Derivados</h2>
          <p className="text-xs text-zinc-400">
            Bandeja de agentes con estado editable y conversación asociada.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              void loadClaims(e.target.value, statusFilter);
            }}
            className="rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="todos">Todos los tipos</option>
            <option value="reclamo">Reclamos</option>
            <option value="ticket_derivado">Tickets derivados</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              void loadClaims(typeFilter, e.target.value);
            }}
            className="rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="todos">Todos los estados</option>
            <option value="abierto">Abierto</option>
            <option value="en_revision">En revisión</option>
            <option value="resuelto">Resuelto</option>
            <option value="cerrado">Cerrado</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-2 lg:col-span-2">
          {claims.length === 0 ? (
            <div className="rounded-xl border border-borderSubtle bg-surface p-6 text-center text-xs text-zinc-400">
              No hay reclamos ni tickets en este filtro.
            </div>
          ) : (
            claims.map((cl) => (
              <button
                key={cl.id}
                type="button"
                onClick={() => void selectClaim(cl)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  selected?.id === cl.id
                    ? "border-cyan-500/50 bg-elevated"
                    : "border-borderSubtle bg-surface hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-white">{cl.tracking_code}</span>
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                    {cl.status}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-zinc-300">{cl.description}</p>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-500">
                  <span>{cl.record_type === "reclamo" ? "Reclamo" : "Derivado"} · {cl.claim_type}</span>
                  <span>{cl.order_code ?? "Sin pedido"}</span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-3">
          {selected ? (
            <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderSubtle pb-3">
                <div className="flex items-center gap-2">
                  <Inbox className="h-4 w-4 text-cyan-400" />
                  <h3 className="font-mono text-sm font-bold text-white">{selected.tracking_code}</h3>
                  <span className="rounded bg-elevated px-2 py-0.5 text-[11px] text-zinc-300">
                    Prioridad: {selected.priority}
                  </span>
                </div>
                <select
                  value={selected.status}
                  onChange={(e) => void handleStatusChange(selected.id, e.target.value as ClaimRecord["status"])}
                  className="rounded-lg border border-cyan-500/40 bg-elevated px-2.5 py-1 text-xs text-cyan-100"
                >
                  <option value="abierto">Abierto</option>
                  <option value="en_revision">En revisión</option>
                  <option value="resuelto">Resuelto</option>
                  <option value="cerrado">Cerrado</option>
                </select>
              </div>

              <div className="space-y-2 text-xs text-zinc-300">
                <p><strong className="text-white">Descripción:</strong> {selected.description}</p>
                <p><strong className="text-white">Pedido:</strong> {selected.order_code ?? "No vinculado"}</p>
                <p><strong className="text-white">Contacto (enmascarado):</strong> {selected.customer_contact_masked || "No registrado"}</p>
                <p className="rounded-lg border border-borderSubtle bg-elevated p-3 text-zinc-300">
                  <strong className="text-cyan-300">Resumen:</strong> {selected.conversation_summary || "Sin resumen."}
                </p>
              </div>

              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-400" />
                  Conversación vinculada
                </h4>
                {messages.length === 0 ? (
                  <p className="rounded-lg border border-borderSubtle bg-canvas p-3 text-xs text-zinc-500">
                    No hay mensajes vinculados directamente a este ticket de demostración.
                  </p>
                ) : (
                  <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-borderSubtle bg-canvas p-3">
                    {messages.map((m) => (
                      <div key={String(m.id)} className={`text-xs ${m.role === "user" ? "text-cyan-200" : "text-zinc-300"}`}>
                        <strong className="uppercase text-[10px] text-zinc-500">{m.role}: </strong>
                        {m.content}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-borderSubtle bg-surface p-8 text-center text-xs text-zinc-400">
              Selecciona un reclamo o ticket para ver el detalle.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
