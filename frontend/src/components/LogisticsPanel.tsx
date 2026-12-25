"use client";

import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock, Truck } from "lucide-react";
import { updateIncidentStatus } from "@/lib/api";
import type { LogisticsIncidentRecord, LogisticsSummary } from "@/lib/types";

interface LogisticsPanelProps {
  summary: LogisticsSummary | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function LogisticsPanel({
  summary,
  loading,
  error,
  onRefresh,
}: LogisticsPanelProps) {
  const [severityFilter, setSeverityFilter] = useState("todas");
  const [statusFilter, setStatusFilter] = useState("todas");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const m = summary?.latest_metric;
  const incidents = (summary?.recent_incidents ?? []).filter((inc) => {
    if (severityFilter !== "todas" && inc.severity !== severityFilter) return false;
    if (statusFilter !== "todas" && inc.status !== statusFilter) return false;
    return true;
  });

  async function handleStatusChange(
    inc: LogisticsIncidentRecord,
    nextStatus: "abierta" | "en_revision" | "resuelta"
  ) {
    setBusyId(String(inc.id));
    setActionError(null);
    try {
      await updateIncidentStatus(inc.id, nextStatus);
      onRefresh();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Panel de Logística e Incidencias
          </h2>
          <p className="text-xs text-zinc-400">
            Indicadores calculados dinámicamente desde pedidos e incidencias del negocio.
          </p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="rounded-lg border border-borderSubtle bg-elevated px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:text-white disabled:opacity-50"
        >
          {loading ? "Actualizando..." : "Actualizar"}
        </button>
      </div>

      {(error || actionError) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          {error ?? actionError}
        </div>
      )}

      {m && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <KpiCard icon={<Clock className="h-4 w-4 text-sky-400" />} label="Pendientes" value={m.pending_orders} accent="text-sky-300" />
            <KpiCard icon={<Truck className="h-4 w-4 text-cyan-400" />} label="En ruta" value={m.in_transit_orders} accent="text-cyan-300" />
            <KpiCard icon={<AlertTriangle className="h-4 w-4 text-amber-400" />} label="Con retraso" value={m.delayed_orders} accent="text-amber-300" />
            <KpiCard icon={<CheckCircle2 className="h-4 w-4 text-emerald-400" />} label="Entregados" value={m.delivered_today} accent="text-emerald-300" />
            <KpiCard icon={<Activity className="h-4 w-4 text-rose-400" />} label="Incidencias" value={m.open_incidents} accent="text-rose-300" />
          </div>

          <div className="rounded-xl border border-borderSubtle bg-surface p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">
                Tasa de entrega a tiempo ({m.metric_date})
              </span>
              <span className="font-mono font-semibold text-emerald-300">
                {Number(m.on_time_rate).toFixed(1)}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, m.on_time_rate))}%` }}
              />
            </div>
            <p className="mt-2.5 text-xs text-zinc-400">{m.notes}</p>
          </div>
        </>
      )}

      {/* Filtros de incidencias */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
          Incidencias ({incidents.length})
        </h3>
        <div className="flex gap-2">
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="todas">Todas las severidades</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="todas">Todos los estados</option>
            <option value="abierta">Abierta</option>
            <option value="en_revision">En revisión</option>
            <option value="resuelta">Resuelta</option>
          </select>
        </div>
      </div>

      {/* Cards de incidencias */}
      <div className="grid gap-3 md:grid-cols-2">
        {incidents.map((inc) => (
          <div key={String(inc.id)} className="rounded-xl border border-borderSubtle bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SeverityPill severity={inc.severity} />
                <span className="font-mono text-xs font-semibold text-white">
                  {inc.order_code ?? "ALMACÉN"}
                </span>
                <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-zinc-400">
                  {inc.category}
                </span>
              </div>
              <select
                disabled={busyId === String(inc.id)}
                value={inc.status}
                onChange={(e) =>
                  void handleStatusChange(inc, e.target.value as "abierta" | "en_revision" | "resuelta")
                }
                className="rounded-md border border-borderSubtle bg-elevated px-2 py-1 text-[11px] text-zinc-200"
              >
                <option value="abierta">Abierta</option>
                <option value="en_revision">En revisión</option>
                <option value="resuelta">Resuelta</option>
              </select>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-200">{inc.summary}</p>
            {inc.suggested_action && (
              <p className="mt-2 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-2.5 py-1.5 text-[11px] text-cyan-200">
                <strong>Acción sugerida:</strong> {inc.suggested_action}
              </p>
            )}
            {inc.reported_at && (
              <p className="mt-2 text-[10px] text-zinc-500">
                Reportada: {new Date(inc.reported_at).toLocaleString("es-PE")}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function KpiCard({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: number; accent: string }) {
  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-400">{label}</span>
        {icon}
      </div>
      <div className={`mt-2 font-mono text-2xl font-bold ${accent}`}>{value}</div>
    </div>
  );
}

function SeverityPill({ severity }: { severity: string }) {
  const styles: Record<string, string> = {
    alta: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    media: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    baja: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  };
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${styles[severity] ?? "border-zinc-700 bg-zinc-800 text-zinc-300"}`}>
      {severity}
    </span>
  );
}
