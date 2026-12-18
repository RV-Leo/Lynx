"use client";

import { useState } from "react";
import { MapPin, Package, Search, AlertCircle } from "lucide-react";
import { fetchOrderByCode } from "@/lib/api";
import type { OrderRecord } from "@/lib/types";
import { OrderStatusBadge } from "./OrderStatusBadge";

const DEMO_CODES = ["LYX-1001", "LYX-1002", "LYX-1004", "LYX-1005", "LYX-1006"];

interface OrderTrackerCardProps {
  compact?: boolean;
}

export function OrderTrackerCard({ compact = false }: OrderTrackerCardProps) {
  const [code, setCode] = useState("LYX-1001");
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(targetCode?: string) {
    const query = (targetCode ?? code).trim().toUpperCase();
    if (!query) return;
    setCode(query);
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrderByCode(query);
      setOrder(data);
    } catch (err) {
      setOrder(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Consulta de Pedido
          </h2>
        </div>
        <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
          LYX-XXXX
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSearch();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Ej. LYX-1001"
          className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-1.5 font-mono text-xs text-white placeholder-zinc-500 outline-none transition focus:border-cyan-500/60"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
        >
          <Search className="h-3.5 w-3.5" />
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {DEMO_CODES.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => void handleSearch(sample)}
            className="rounded-md border border-borderSubtle bg-elevated px-2 py-0.5 font-mono text-[11px] text-zinc-400 transition hover:border-zinc-600 hover:text-white"
          >
            {sample}
          </button>
        ))}
      </div>

      {loading && (
        <div className="mt-3 animate-pulse rounded-lg border border-borderSubtle bg-elevated p-3 text-xs text-zinc-400">
          Consultando estado en base de datos...
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {order && !loading && (
        <div className="mt-3 space-y-2.5 rounded-lg border border-borderSubtle bg-elevated p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-white">
              {order.code}
            </span>
            <OrderStatusBadge status={order.status} />
          </div>

          <div className="flex items-center gap-1.5 text-xs text-zinc-400">
            <MapPin className="h-3.5 w-3.5 text-zinc-500" />
            <span>{order.district}</span>
            {order.estimated_delivery && (
              <>
                <span className="text-zinc-600">·</span>
                <span>Est. {order.estimated_delivery}</span>
              </>
            )}
          </div>

          <p className="text-xs leading-relaxed text-zinc-300">
            {order.tracking_note}
          </p>

          {!compact && order.items.length > 0 && (
            <div className="border-t border-borderSubtle pt-2">
              <p className="mb-1 text-[11px] font-medium text-zinc-400">
                Artículos ficticios:
              </p>
              <ul className="space-y-1 text-xs text-zinc-300">
                {order.items.map((item) => (
                  <li key={item.sku} className="flex justify-between gap-2">
                    <span>
                      {item.qty}x {item.name}
                    </span>
                    <span className="font-mono text-zinc-400">
                      S/ {item.price_pen.toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
