"use client";

import { useEffect, useState } from "react";
import { Activity, Clock, Database, HelpCircle, MessageSquare } from "lucide-react";
import { fetchConversationMessages, fetchConversationsAndTraces, fetchUnansweredGroups } from "@/lib/api";
import type { ConversationSummary, QueryTraceRecord, UnansweredGroup } from "@/lib/types";

export function ConversationsTab() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [traces, setTraces] = useState<QueryTraceRecord[]>([]);
  const [unanswered, setUnanswered] = useState<UnansweredGroup[]>([]);
  const [subTab, setSubTab] = useState<"history" | "traces" | "unanswered">("history");
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string | number; role: string; content: string; model_used?: string | null; latency_ms?: number | null }>>([]);

  useEffect(() => {
    void fetchConversationsAndTraces()
      .then((data) => {
        setConversations(data.conversations);
        setTraces(data.traces);
        if (data.conversations[0]) {
          void openSession(data.conversations[0].session_id);
        }
      })
      .catch(() => {});
    void fetchUnansweredGroups().then(setUnanswered).catch(() => {});
  }, []);

  async function openSession(sessionId: string) {
    setSelectedSession(sessionId);
    try {
      const res = await fetchConversationMessages(sessionId);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Conversaciones y Trazabilidad</h2>
          <p className="text-xs text-zinc-400">
            Historial completo, fragmentos recuperados, modelo, latencia y preguntas sin respuesta agrupadas.
          </p>
        </div>
        <div className="flex gap-1 rounded-lg border border-borderSubtle bg-canvas p-1">
          {[
            { id: "history", label: "Historial", icon: <MessageSquare className="h-3.5 w-3.5" /> },
            { id: "traces", label: "Trazabilidad RAG", icon: <Activity className="h-3.5 w-3.5" /> },
            { id: "unanswered", label: `Sin respuesta (${unanswered.length})`, icon: <HelpCircle className="h-3.5 w-3.5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as "history" | "traces" | "unanswered")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                subTab === tab.id ? "bg-elevated text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === "history" && (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="space-y-2 lg:col-span-2">
            {conversations.length === 0 ? (
              <div className="rounded-xl border border-borderSubtle bg-surface p-6 text-center text-xs text-zinc-400">
                Aún no hay conversaciones guardadas. Envía un mensaje en el chat o en el widget.
              </div>
            ) : (
              conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void openSession(c.session_id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selectedSession === c.session_id
                      ? "border-cyan-500/50 bg-elevated"
                      : "border-borderSubtle bg-surface hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-white">{c.session_id}</span>
                    <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] uppercase text-cyan-300">
                      {c.channel}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-zinc-400">{c.last_message || "Sin mensajes"}</p>
                  <div className="mt-1 text-[10px] text-zinc-500">
                    {c.message_count} mensajes {c.escalated ? "· Derivada" : ""}
                  </div>
                </button>
              ))
            )}
          </div>
          <div className="space-y-2 rounded-xl border border-borderSubtle bg-surface p-4 lg:col-span-3">
            {messages.length === 0 ? (
              <p className="text-xs text-zinc-400">Selecciona una sesión para inspeccionar los mensajes.</p>
            ) : (
              messages.map((m) => (
                <div key={String(m.id)} className="rounded-lg border border-borderSubtle bg-elevated p-3 text-xs">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-400">
                    <span className="font-semibold uppercase text-cyan-300">{m.role}</span>
                    <span>
                      {m.model_used ? `${m.model_used} · ` : ""}
                      {m.latency_ms ? `${m.latency_ms} ms` : ""}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-zinc-200">{m.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "traces" && (
        <div className="overflow-x-auto rounded-xl border border-borderSubtle bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="bg-elevated text-zinc-400">
              <tr>
                <th className="px-3 py-2.5">Consulta</th>
                <th className="px-3 py-2.5">Intención</th>
                <th className="px-3 py-2.5">Modelo</th>
                <th className="px-3 py-2.5">Latencia</th>
                <th className="px-3 py-2.5">Fragmentos usados</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle text-zinc-200">
              {traces.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                    Aún no hay trazas en query_logs.
                  </td>
                </tr>
              ) : (
                traces.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2.5">{t.question}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-cyan-300">{t.intent}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded bg-canvas px-2 py-0.5 font-mono text-[10px]">
                        <Database className="h-3 w-3" /> {t.model} ({t.mode})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      <span className="inline-flex items-center gap-1 text-zinc-300">
                        <Clock className="h-3 w-3" /> {t.latency_ms} ms
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-zinc-400">
                      {t.sources_snapshot.length > 0
                        ? t.sources_snapshot.map((s) => `${s.document_slug} p.${s.page_number}`).join(", ")
                        : "Sin fragmentos"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "unanswered" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {unanswered.length === 0 ? (
            <div className="col-span-full rounded-xl border border-borderSubtle bg-surface p-6 text-center text-xs text-zinc-400">
              No hay preguntas sin respuesta registradas todavía.
            </div>
          ) : (
            unanswered.map((g) => (
              <div key={g.topic} className="rounded-xl border border-amber-500/30 bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{g.topic}</h3>
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                    {g.count} consulta(s)
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-cyan-300">{g.suggested_document}</p>
                <ul className="mt-2.5 space-y-1 text-xs text-zinc-400">
                  {g.sample_questions.map((q) => (
                    <li key={q}>• {q}</li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
