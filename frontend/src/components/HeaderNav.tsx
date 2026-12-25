"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  History,
  Inbox,
  MessageSquare,
  Package,
  Settings,
  Store,
} from "lucide-react";
import type { SystemHealth, UserRole } from "@/lib/types";

export type ActiveTab = "chat" | "orders" | "logistics" | "claims" | "conversations" | "docs" | "settings";

interface HeaderNavProps {
  activeTab: ActiveTab;
  health: SystemHealth;
  userRole: UserRole;
  onChangeRole: (role: UserRole) => void;
  onSelectTab: (tab: ActiveTab) => void;
}

export function HeaderNav({
  activeTab,
  health,
  userRole,
  onChangeRole,
  onSelectTab,
}: HeaderNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-borderSubtle bg-surface/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-borderSubtle bg-white p-0.5 shadow-sm">
            <img src="/lynx-logo.png" alt="Isotipo de Lynx" className="h-full w-full scale-110 object-contain" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-white">Lynx Admin</span>
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                Brava Tech &amp; Hogar (Demo)
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              {health.mode === "llm"
                ? `LLM activo: ${health.llmProvider}/${health.llmModel}`
                : "Modo respaldo determinista (sin clave LLM)"}
              {health.embeddingModel ? ` · Emb: ${health.embeddingModel}` : ""}
            </p>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-1 rounded-lg border border-borderSubtle bg-canvas p-1">
          <TabButton active={activeTab === "chat"} onClick={() => onSelectTab("chat")} icon={<MessageSquare className="h-3.5 w-3.5" />} label="Asistente" />
          <TabButton active={activeTab === "orders"} onClick={() => onSelectTab("orders")} icon={<Package className="h-3.5 w-3.5" />} label="Pedidos" />
          <TabButton active={activeTab === "logistics"} onClick={() => onSelectTab("logistics")} icon={<BarChart3 className="h-3.5 w-3.5" />} label="Logística" />
          <TabButton active={activeTab === "claims"} onClick={() => onSelectTab("claims")} icon={<Inbox className="h-3.5 w-3.5" />} label="Reclamos" />
          <TabButton active={activeTab === "conversations"} onClick={() => onSelectTab("conversations")} icon={<History className="h-3.5 w-3.5" />} label="Trazas" />
          <TabButton active={activeTab === "docs"} onClick={() => onSelectTab("docs")} icon={<BookOpen className="h-3.5 w-3.5" />} label="Documentos" />
          <TabButton active={activeTab === "settings"} onClick={() => onSelectTab("settings")} icon={<Settings className="h-3.5 w-3.5" />} label="Config" />
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/tienda"
            className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-200 transition hover:bg-teal-500/20"
          >
            <Store className="h-3.5 w-3.5" />
            Ver tienda
          </Link>
          <select
            aria-label="Rol de demostración"
            value={userRole}
            onChange={(e) => onChangeRole(e.target.value as UserRole)}
            className="rounded-lg border border-borderSubtle bg-elevated px-2 py-1 text-[11px] font-medium text-zinc-200"
          >
            <option value="admin">Rol: Admin</option>
            <option value="agent">Rol: Agent</option>
          </select>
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
        active ? "bg-elevated text-white shadow-sm" : "text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}
