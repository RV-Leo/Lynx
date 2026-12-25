"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, MapPin, Package, Search, AlertTriangle } from "lucide-react";
import { fetchOrderByCode, fetchOrders } from "@/lib/api";
import type { OrderRecord } from "@/lib/types";
import { OrderStatusBadge } from "./OrderStatusBadge";

const STATUS_FILTERS = [
  { id: "todos", label: "Todos" },
  { id: "recibido", label: "Recibido" },
  { id: "en_preparacion", label: "En preparación" },
  { id: "despachado", label: "Despachado" },
  { id: "en_ruta", label: "En ruta" },
  { id: "entregado", label: "Entregado" },
  { id: "retrasado", label: "Retrasado" },
  { id: "incidencia_reportada", label: "Incidencia" },
  { id: "listo_para_retiro", label: "Retiro" },
];

export function OrdersTab() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [selected, setSelected] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadList(q = query, st = statusFilter) {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchOrders({ q, status: st });
      setOrders(list);
      if (list.length > 0 && (!selected || !list.some((o) => o.code === selected.code))) {
        setSelected(list[0]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadList("", "todos");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSelect(code: string) {
    try {
      const detail = await fetchOrderByCode(code);
      setSelected(detail);
    } catch {
      const fallback = orders.find((o) => o.code === code) ?? null;
      setSelected(fallback);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Gestión de Pedidos</h2>
          <p className="text-xs text-zinc-400">
            Buscador, filtros por estado, línea de tiempo de 5 etapas e incidencias relacionadas.
          </p>
        </div>
        <span className="rounded-full border border-borderSubtle bg-elevated px-2.5 py-1 font-mono text-[11px] text-zinc-300">
          {orders.length} pedidos
        </span>
      </div>

      {/* Buscador y filtros */}
      <div className="flex flex-col gap-3 rounded-xl border border-borderSubtle bg-surface p-3.5 sm:flex-row sm:items-center">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadList(query, statusFilter);
          }}
          className="flex flex-1 gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por código (LYX-1001), cliente o distrito..."
            className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500/60"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
          >
            <Search className="h-3.5 w-3.5" />
            Buscar
          </button>
        </form>
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setStatusFilter(f.id);
                void loadList(query, f.id);
              }}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                statusFilter === f.id
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                  : "border border-borderSubtle bg-elevated text-zinc-400 hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        {/* Lista de pedidos */}
        <div className="space-y-2 lg:col-span-2">
          {loading ? (
            <div className="rounded-xl border border-borderSubtle bg-surface p-4 text-xs text-zinc-400">
              Cargando pedidos...
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-xl border border-borderSubtle bg-surface p-4 text-xs text-zinc-400">
              No se encontraron pedidos con esos filtros.
            </div>
          ) : (
            orders.map((ord) => (
              <button
                key={ord.code}
                type="button"
                onClick={() => void handleSelect(ord.code)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  selected?.code === ord.code
                    ? "border-cyan-500/50 bg-elevated"
                    : "border-borderSubtle bg-surface hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-white">{ord.code}</span>
                  <OrderStatusBadge status={ord.status} />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>{ord.customer_alias}</span>
                  <span className="font-mono text-zinc-300">S/ {ord.total_pen.toFixed(2)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
                  <MapPin className="h-3 w-3" />
                  <span>{ord.district}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Detalle del pedido seleccionado */}
        <div className="lg:col-span-3">
          {selected ? (
            <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borderSubtle pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-cyan-400" />
                    <h3 className="font-mono text-base font-bold text-white">{selected.code}</h3>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {selected.customer_alias} · {selected.district} · Est.:{" "}
                    {selected.estimated_delivery ?? "Por confirmar"}
                  </p>
                </div>
                <OrderStatusBadge status={selected.status} />
              </div>

              <p className="rounded-lg border border-borderSubtle bg-elevated p-3 text-xs text-zinc-300">
                {selected.tracking_note}
              </p>

              {/* Timeline 5 etapas */}
              {selected.timeline && selected.timeline.length > 0 && (
                <div>
                  <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Línea de tiempo
                  </h4>
                  <div className="grid gap-2 sm:grid-cols-5">
                    {selected.timeline.map((step) => (
                      <div
                        key={step.stage}
                        className={`rounded-lg border p-2.5 text-[11px] ${
                          step.done
                            ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-100"
                            : "border-borderSubtle bg-canvas text-zinc-500"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          {step.done ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400" />
                          ) : (
                            <Circle className="h-3.5 w-3.5 text-zinc-600" />
                          )}
                          <span className="truncate">{step.label}</span>
                        </div>
                        {step.note && <p className="mt-1 text-[10px] opacity-80">{step.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Artículos */}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Artículos
                </h4>
                <div className="overflow-hidden rounded-lg border border-borderSubtle">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas text-zinc-400">
                      <tr>
                        <th className="px-3 py-2">Producto</th>
                        <th className="px-3 py-2">Cant.</th>
                        <th className="px-3 py-2 text-right">Precio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borderSubtle text-zinc-200">
                      {selected.items.map((item) => (
                        <tr key={item.sku}>
                          <td className="px-3 py-2">
                            {item.name} <span className="font-mono text-[10px] text-zinc-500">({item.sku})</span>
                          </td>
                          <td className="px-3 py-2 font-mono">{item.qty}</td>
                          <td className="px-3 py-2 text-right font-mono">S/ {item.price_pen.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2 flex justify-end text-sm font-bold text-white">
                  Total: S/ {selected.total_pen.toFixed(2)}
                </div>
              </div>

              {/* Incidencias relacionadas */}
              {selected.related_incidents && selected.related_incidents.length > 0 && (
                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Incidencias relacionadas
                  </h4>
                  <div className="space-y-2">
                    {selected.related_incidents.map((inc) => (
                      <div key={String(inc.id)} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                        <div className="font-semibold uppercase">
                          [{inc.severity}] {inc.category} · {inc.status}
                        </div>
                        <p className="mt-1">{inc.summary}</p>
                        {inc.suggested_action && (
                          <p className="mt-1 text-[11px] text-amber-200/80">
                            Acción sugerida: {inc.suggested_action}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-borderSubtle bg-surface p-8 text-center text-xs text-zinc-400">
              Selecciona un pedido para ver su detalle completo.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
