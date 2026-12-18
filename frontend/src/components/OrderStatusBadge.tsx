"use client";

const STATUS_MAP: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  en_preparacion: {
    label: "En preparación",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    dotClass: "bg-sky-400",
  },
  listo_para_retiro: {
    label: "Listo para retiro",
    badgeClass: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
    dotClass: "bg-indigo-400",
  },
  en_ruta: {
    label: "En ruta",
    badgeClass: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    dotClass: "bg-cyan-400",
  },
  entregado: {
    label: "Entregado",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  retrasado: {
    label: "Retrasado",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    dotClass: "bg-amber-400",
  },
  incidencia_reportada: {
    label: "Incidencia reportada",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    dotClass: "bg-rose-400",
  },
  cancelado: {
    label: "Cancelado",
    badgeClass: "border-zinc-600/40 bg-zinc-700/20 text-zinc-400",
    dotClass: "bg-zinc-400",
  },
};

export function OrderStatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] ?? {
    label: status,
    badgeClass: "border-zinc-600/40 bg-zinc-800 text-zinc-300",
    dotClass: "bg-zinc-400",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} />
      {cfg.label}
    </span>
  );
}
