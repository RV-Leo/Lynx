"use client";

import type { ReactNode } from "react";
import { BarChart3, BookOpen, MessageSquare, Package } from "lucide-react";
import type { SystemHealth } from "@/lib/types";

export type ActiveTab = "chat" | "orders" | "logistics" | "docs";

interface HeaderNavProps {
  activeTab: ActiveTab;
  health: SystemHealth;
  onSelectTab: (tab: ActiveTab) => void;
}

export function HeaderNav({
  activeTab,
  health,
  onSelectTab,
}: HeaderNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-borderSubtle bg-surface/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-borderSubtle bg-white p-0.5 shadow-sm">
            <img
              src="/lynx-logo.png"
              alt="Isotipo de Lynx"
              className="h-full w-full scale-110 object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-white">
                Lynx
              </span>
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                Demo Portafolio
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Asistente de Atención al Cliente y Logística
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-1 rounded-lg border border-borderSubtle bg-canvas p-1">
          <TabButton
            active={activeTab === "chat"}
            onClick={() => onSelectTab("chat")}
            icon={<MessageSquare className="h-3.5 w-3.5" />}
            label="Asistente"
          />
          <TabButton
            active={activeTab === "orders"}
            onClick={() => onSelectTab("orders")}
            icon={<Package className="h-3.5 w-3.5" />}
            label="Pedidos"
          />
          <TabButton
            active={activeTab === "logistics"}
            onClick={() => onSelectTab("logistics")}
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            label="Logística"
          />
          <TabButton
            active={activeTab === "docs"}
            onClick={() => onSelectTab("docs")}
            icon={<BookOpen className="h-3.5 w-3.5" />}
            label="Documentos"
          />
        </nav>

        <div className="hidden items-center gap-2 sm:flex">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              health.status === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health.status === "ok" ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {health.status === "ok" ? "Sistema operativo" : "Servicio limitado"}
          </span>
        </div>
      </div>
    </header>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
        active
          ? "bg-elevated text-white shadow-sm"
          : "text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {icon}
      <span className="hidden xs:inline sm:inline">{label}</span>
    </button>
  );
}
