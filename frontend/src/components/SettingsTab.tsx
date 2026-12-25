"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Save, Settings } from "lucide-react";
import { API_BASE, fetchTenantSettings, saveTenantSettings } from "@/lib/api";
import type { TenantSettings, UserRole } from "@/lib/types";

export function SettingsTab({ userRole }: { userRole: UserRole }) {
  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [domainsText, setDomainsText] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void fetchTenantSettings()
      .then((data) => {
        setSettings(data);
        setDomainsText((data.allowed_domains ?? []).join("\n"));
      })
      .catch((err) => setFeedback((err as Error).message));
  }, []);

  const isAdmin = userRole === "admin";
  const snippet = settings
    ? `<script src="${API_BASE}/widget.js" data-key="${settings.public_key}"></script>`
    : "";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!settings || !isAdmin) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await saveTenantSettings({
        assistant_name: settings.assistant_name,
        assistant_tone: settings.assistant_tone,
        welcome_message: settings.welcome_message,
        primary_color: settings.primary_color,
        secondary_color: settings.secondary_color,
        background_color: settings.background_color,
        allowed_domains: domainsText
          .split(/\r?\n/)
          .map((d) => d.trim())
          .filter(Boolean),
        escalation_threshold: Number(settings.escalation_threshold),
      });
      setSettings(updated);
      setFeedback("Configuración guardada correctamente.");
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!settings) {
    return (
      <div className="rounded-xl border border-borderSubtle bg-surface p-6 text-xs text-zinc-400">
        {feedback ?? "Cargando configuración del asistente..."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Settings className="h-4 w-4 text-cyan-400" />
            Configuración del Asistente y Widget
          </h2>
          <p className="text-xs text-zinc-400">
            Personaliza el comportamiento, colores de marca, dominios autorizados y umbral de derivación.
          </p>
        </div>
        {!isAdmin && (
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200">
            Solo lectura (rol agent)
          </span>
        )}
      </div>

      {/* Snippet de instalación del widget */}
      <div className="rounded-xl border border-cyan-500/30 bg-surface p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-cyan-200">Código para instalar el Widget en tu web</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(snippet);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-elevated px-2.5 py-1 text-[11px] text-zinc-200 hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-borderSubtle bg-canvas p-3 font-mono text-xs text-cyan-300">
          {snippet}
        </pre>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="grid gap-4 rounded-xl border border-borderSubtle bg-surface p-5 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-zinc-300">Nombre del asistente</span>
          <input
            type="text"
            disabled={!isAdmin}
            value={settings.assistant_name}
            onChange={(e) => setSettings({ ...settings, assistant_name: e.target.value })}
            className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-2 text-white disabled:opacity-60"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-zinc-300">Tono del asistente</span>
          <select
            disabled={!isAdmin}
            value={settings.assistant_tone}
            onChange={(e) => setSettings({ ...settings, assistant_tone: e.target.value })}
            className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-2 text-white disabled:opacity-60"
          >
            <option value="cercano y claro">Cercano y claro</option>
            <option value="formal y profesional">Formal y profesional</option>
            <option value="breve y directo">Breve y directo</option>
          </select>
        </label>

        <label className="space-y-1 text-xs sm:col-span-2">
          <span className="font-medium text-zinc-300">Mensaje de bienvenida</span>
          <textarea
            rows={2}
            disabled={!isAdmin}
            value={settings.welcome_message}
            onChange={(e) => setSettings({ ...settings, welcome_message: e.target.value })}
            className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-2 text-white disabled:opacity-60"
          />
        </label>

        <div className="grid grid-cols-3 gap-3 sm:col-span-2">
          <label className="space-y-1 text-xs">
            <span className="text-zinc-300">Color primario</span>
            <input
              type="color"
              disabled={!isAdmin}
              value={settings.primary_color}
              onChange={(e) => setSettings({ ...settings, primary_color: e.target.value })}
              className="h-9 w-full rounded border border-borderSubtle bg-canvas"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-300">Color secundario</span>
            <input
              type="color"
              disabled={!isAdmin}
              value={settings.secondary_color}
              onChange={(e) => setSettings({ ...settings, secondary_color: e.target.value })}
              className="h-9 w-full rounded border border-borderSubtle bg-canvas"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-300">Color de fondo</span>
            <input
              type="color"
              disabled={!isAdmin}
              value={settings.background_color}
              onChange={(e) => setSettings({ ...settings, background_color: e.target.value })}
              className="h-9 w-full rounded border border-borderSubtle bg-canvas"
            />
          </label>
        </div>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-zinc-300">Dominios permitidos (uno por línea)</span>
          <textarea
            rows={3}
            disabled={!isAdmin}
            value={domainsText}
            onChange={(e) => setDomainsText(e.target.value)}
            className="w-full rounded-lg border border-borderSubtle bg-canvas px-3 py-2 font-mono text-[11px] text-white disabled:opacity-60"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-zinc-300">
            Umbral mínimo de similitud / derivación ({settings.escalation_threshold.toFixed(2)})
          </span>
          <input
            type="range"
            min="0.1"
            max="0.9"
            step="0.05"
            disabled={!isAdmin}
            value={settings.escalation_threshold}
            onChange={(e) =>
              setSettings({ ...settings, escalation_threshold: Number(e.target.value) })
            }
            className="w-full accent-cyan-400"
          />
          <span className="block text-[11px] text-zinc-500">
            Si el mejor fragmento tiene puntaje menor a este valor, el asistente no inventa y ofrece derivar a un humano.
          </span>
        </label>

        {feedback && (
          <div className="sm:col-span-2 rounded-lg border border-borderSubtle bg-elevated px-3 py-2 text-xs text-cyan-200">
            {feedback}
          </div>
        )}

        {isAdmin && (
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Guardando..." : "Guardar cambios"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
