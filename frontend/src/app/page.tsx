"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  FileText,
  LifeBuoy,
  Plus,
  Send,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { ClaimsTab } from "@/components/ClaimsTab";
import { ConversationsTab } from "@/components/ConversationsTab";
import { DocumentModal } from "@/components/DocumentModal";
import { DocumentsTab } from "@/components/DocumentsTab";
import { HeaderNav, type ActiveTab } from "@/components/HeaderNav";
import { LogisticsPanel } from "@/components/LogisticsPanel";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { OrdersTab } from "@/components/OrdersTab";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import { SettingsTab } from "@/components/SettingsTab";
import {
  archiveDocument,
  createEscalation,
  deleteDocument,
  fetchDocumentDetail,
  fetchDocuments,
  fetchHealth,
  fetchLogisticsMetrics,
  sendChatMessage,
  setDemoRole,
  uploadDocument,
} from "@/lib/api";
import type {
  ChatMessage,
  DocumentDetail,
  DocumentSummary,
  LogisticsSummary,
  PendingActionConfirmation,
  SystemHealth,
  UserRole,
} from "@/lib/types";

const EXAMPLE_QUESTIONS = [
  "¿Cuál es el plazo de devolución para audífonos y electrodomésticos?",
  "¿En qué distritos entregan y cuánto cuesta el envío?",
  "Mi licuadora llegó golpeada, ¿qué evidencia necesito para reportar?",
  "¿Cuál es el estado de mi pedido LYX-1001?",
  "Quiero crear un reclamo para el pedido LYX-1005 porque llegó roto",
  "¿Aceptan pagos con criptomonedas o envíos internacionales?",
];

function createSessionId(): string {
  return `lynx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [userRole, setUserRole] = useState<UserRole>("admin");
  const [sessionId, setSessionId] = useState<string>("lynx-sesion-demo");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [health, setHealth] = useState<SystemHealth>({ status: "ok", mode: "demo" });
  const [metrics, setMetrics] = useState<LogisticsSummary | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentMessage, setDocumentMessage] = useState<string | null>(null);
  const [modalDoc, setModalDoc] = useState<DocumentDetail | null>(null);
  const [modalSection, setModalSection] = useState<string | undefined>(undefined);
  const [modalLoading, setModalLoading] = useState(false);

  const [escalatingId, setEscalatingId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const handleChangeRole = (nextRole: UserRole) => {
    setUserRole(nextRole);
    setDemoRole(nextRole);
  };

  const loadMetrics = useCallback(async () => {
    setMetricsLoading(true);
    setMetricsError(null);
    try {
      const data = await fetchLogisticsMetrics();
      setMetrics(data);
    } catch (err) {
      setMetricsError((err as Error).message);
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    setSessionId(createSessionId());
    void fetchHealth().then(setHealth);
    void loadMetrics();
    void fetchDocuments()
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, [loadMetrics]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function handleSend(textOverride?: string, confirmAction?: PendingActionConfirmation) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    setChatError(null);
    if (!textOverride) setInput("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const res = await sendChatMessage(text, sessionId, confirmAction);
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer,
        intent: res.intent,
        sources: res.sources,
        toolExecutions: res.tool_executions,
        pendingConfirmation: res.pending_confirmation,
        escalated: res.escalated,
        escalationReason: res.escalation_reason,
        orderData: res.order_data,
        metricsData: res.metrics_data,
        model: res.model,
        latencyMs: res.latency_ms,
        timestamp: new Date().toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmPending(msgId: string, action: PendingActionConfirmation) {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, confirmationHandled: true } : m))
    );
    await handleSend("Confirmo ejecutar la acción solicitada.", action);
  }

  function handleCancelPending(msgId: string) {
    setMessages((prev) => [
      ...prev.map((m) => (m.id === msgId ? { ...m, confirmationHandled: true } : m)),
      {
        id: `cancel-${Date.now()}`,
        role: "assistant",
        content: "Acción cancelada. No se modificó ningún registro.",
        timestamp: new Date().toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  }

  async function handleOpenDocument(slug: string, sectionTitle?: string) {
    setModalSection(sectionTitle);
    setModalLoading(true);
    setModalDoc(null);
    try {
      const doc = await fetchDocumentDetail(slug);
      setModalDoc(doc);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setModalLoading(false);
    }
  }

  async function handleUpload(
    file: File,
    options?: { replaceId?: string | number; effectiveDate?: string }
  ) {
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) {
      setDocumentMessage("Solo se aceptan archivos PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setDocumentMessage("El PDF supera el máximo permitido de 10 MB.");
      return;
    }
    setDocumentBusy(true);
    setDocumentMessage("Indexando PDF por página…");
    try {
      await uploadDocument(file, options);
      setDocuments(await fetchDocuments());
      setDocumentMessage("Documento indexado. La versión vigente ya está activa para el asistente.");
    } catch (error) {
      setDocumentMessage(error instanceof Error ? error.message : "No se pudo indexar el PDF.");
    } finally {
      setDocumentBusy(false);
    }
  }

  async function handleArchive(id: string | number, archived: boolean) {
    setDocumentBusy(true);
    try {
      await archiveDocument(id, archived);
      setDocuments(await fetchDocuments());
      setDocumentMessage(archived ? "Documento archivado (ya no se usa en RAG)." : "Documento reactivado.");
    } catch (error) {
      setDocumentMessage(error instanceof Error ? error.message : "No se pudo cambiar el estado.");
    } finally {
      setDocumentBusy(false);
    }
  }

  async function handleEscalate(msg: ChatMessage) {
    if (escalatingId) return;
    setEscalatingId(msg.id);
    try {
      const res = await createEscalation({
        sessionId,
        reason: msg.escalationReason ?? "Solicitud escalada manualmente desde el chat.",
        orderCode: msg.orderData?.code,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `esc-${Date.now()}`,
          role: "assistant",
          content: `Ticket creado con código **${res.ticketCode}**. ${res.message}`,
          timestamp: new Date().toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setEscalatingId(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-center text-xs font-medium text-amber-200">
        Demostración — Brava Tech &amp; Hogar es ficticio. {health.mode === "demo" ? "LLM en modo respaldo determinista (sin clave externa)." : `LLM activo: ${health.llmModel}.`}
      </div>

      <HeaderNav
        activeTab={activeTab}
        health={health}
        userRole={userRole}
        onChangeRole={handleChangeRole}
        onSelectTab={setActiveTab}
      />

      <main className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-5">
        {activeTab === "chat" && (
          <aside className="hidden w-76 shrink-0 flex-col gap-4 lg:flex xl:w-80">
            <button
              onClick={() => {
                setMessages([]);
                setChatError(null);
                setSessionId(createSessionId());
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-borderSubtle bg-elevated px-4 py-2.5 text-xs font-semibold text-white transition hover:border-cyan-500/40 hover:bg-surface"
            >
              <Plus className="h-4 w-4 text-cyan-400" />
              Nueva conversación
            </button>

            <OrderTrackerCard compact />

            {metrics?.latest_metric && (
              <div className="rounded-xl border border-borderSubtle bg-surface p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Pulso Logístico
                  </span>
                  <button
                    onClick={() => setActiveTab("logistics")}
                    className="text-[11px] text-cyan-300 hover:underline"
                  >
                    Ver panel
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                    <span className="text-zinc-400">Pendientes</span>
                    <div className="mt-0.5 font-mono text-base font-bold text-sky-300">{metrics.latest_metric.pending_orders}</div>
                  </div>
                  <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                    <span className="text-zinc-400">Retraso</span>
                    <div className="mt-0.5 font-mono text-base font-bold text-amber-300">{metrics.latest_metric.delayed_orders}</div>
                  </div>
                  <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                    <span className="text-zinc-400">En ruta</span>
                    <div className="mt-0.5 font-mono text-base font-bold text-cyan-300">{metrics.latest_metric.in_transit_orders}</div>
                  </div>
                  <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                    <span className="text-zinc-400">A tiempo</span>
                    <div className="mt-0.5 font-mono text-base font-bold text-emerald-300">
                      {Number(metrics.latest_metric.on_time_rate).toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}

        <section className="flex min-w-0 flex-1 flex-col">
          {activeTab === "chat" && (
            <div className="flex h-[calc(100vh-11.5rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
              <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                {messages.length === 0 ? (
                  <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center">
                    <div className="mb-4 flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-borderSubtle bg-white p-1 shadow-lg">
                      <img src="/lynx-logo.png" alt="Lynx" className="h-full w-full scale-110 object-contain" />
                    </div>
                    <h1 className="text-xl font-semibold tracking-tight text-white">
                      Consola del Asistente — Brava Tech &amp; Hogar
                    </h1>
                    <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-400">
                      Prueba RAG con citas por página, consulta de pedidos (
                      <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[11px] text-cyan-300">
                        LYX-1001
                      </code>
                      ), creación de reclamos con confirmación y derivación a humanos.
                    </p>

                    <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                      {EXAMPLE_QUESTIONS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => void handleSend(q)}
                          className="group flex items-start justify-between gap-2 rounded-xl border border-borderSubtle bg-elevated p-3 text-left text-xs text-zinc-300 transition hover:border-cyan-500/40 hover:text-white"
                        >
                          <span className="leading-relaxed">{q}</span>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-cyan-300" />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[82%] ${
                          msg.role === "user"
                            ? "border border-cyan-500/30 bg-cyan-500/15 text-white"
                            : "border border-borderSubtle bg-elevated text-zinc-200"
                        }`}
                      >
                        {msg.role === "assistant" ? (
                          <MarkdownRenderer content={msg.content} />
                        ) : (
                          <div className="whitespace-pre-wrap">{msg.content}</div>
                        )}

                        {msg.orderData && (
                          <div className="mt-3 rounded-xl border border-borderSubtle bg-surface p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-white">{msg.orderData.code}</span>
                              <OrderStatusBadge status={msg.orderData.status} />
                            </div>
                            <p className="mt-1.5 text-zinc-400">
                              Distrito: {msg.orderData.district} · Total: S/ {msg.orderData.total_pen.toFixed(2)}
                            </p>
                          </div>
                        )}

                        {msg.toolExecutions && msg.toolExecutions.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {msg.toolExecutions.map((t, i) => (
                              <span
                                key={`${t.tool_name}-${i}`}
                                className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] text-indigo-200"
                              >
                                <Wrench className="h-2.5 w-2.5" />
                                {t.tool_name} ({t.status})
                              </span>
                            ))}
                          </div>
                        )}

                        {msg.pendingConfirmation && !msg.confirmationHandled && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                            <button
                              type="button"
                              onClick={() => void handleConfirmPending(msg.id, msg.pendingConfirmation!)}
                              className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-cyan-400"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Confirmar y ejecutar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelPending(msg.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-borderSubtle bg-surface px-3 py-1.5 text-zinc-300 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" />
                              Cancelar
                            </button>
                          </div>
                        )}

                        {msg.sources && msg.sources.length > 0 && (
                          <div className="mt-3 border-t border-borderSubtle pt-2.5">
                            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                              <FileText className="h-3 w-3 text-cyan-400" />
                              Fuentes citadas
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.sources.map((src, idx) => (
                                <button
                                  key={`${src.document_slug}-${idx}`}
                                  type="button"
                                  onClick={() => void handleOpenDocument(src.document_slug, src.section_title)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-2.5 py-1 text-left text-[11px] text-cyan-200 transition hover:border-cyan-500/50"
                                >
                                  <span className="font-medium">{src.document_title}</span>
                                  <span className="text-zinc-500">·</span>
                                  <span className="text-zinc-300">pág. {src.page_number ?? 1}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {msg.escalated && !msg.pendingConfirmation && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                            <div className="flex items-center gap-2">
                              <LifeBuoy className="h-4 w-4 shrink-0 text-amber-300" />
                              <span>¿Derivar esta consulta a un agente humano?</span>
                            </div>
                            <button
                              type="button"
                              disabled={escalatingId === msg.id}
                              onClick={() => void handleEscalate(msg)}
                              className="rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                            >
                              {escalatingId === msg.id ? "Creando ticket..." : "Derivar a humano"}
                            </button>
                          </div>
                        )}
                      </div>
                      <span className="mt-1 px-1 text-[10px] text-zinc-500">
                        {msg.role === "user" ? "Tú" : `Lynx (${msg.model ?? "demo"})`} · {msg.timestamp}
                        {msg.latencyMs ? ` · ${msg.latencyMs} ms` : ""}
                      </span>
                    </div>
                  ))
                )}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <Sparkles className="h-4 w-4 animate-spin text-cyan-400" />
                    <span>Consultando documentos vigentes y herramientas...</span>
                  </div>
                )}

                {chatError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{chatError}</span>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                className="border-t border-borderSubtle bg-elevated p-3 sm:p-4"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={600}
                    placeholder="Pregunta sobre políticas, pedido LYX-1001, crear un reclamo o hablar con un humano..."
                    className="w-full rounded-xl border border-borderSubtle bg-canvas px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/60"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === "orders" && <OrdersTab />}

          {activeTab === "logistics" && (
            <LogisticsPanel
              summary={metrics}
              loading={metricsLoading}
              error={metricsError}
              onRefresh={() => void loadMetrics()}
            />
          )}

          {activeTab === "claims" && <ClaimsTab />}

          {activeTab === "conversations" && <ConversationsTab />}

          {activeTab === "docs" && (
            <DocumentsTab
              documents={documents}
              documentBusy={documentBusy}
              documentMessage={documentMessage}
              userRole={userRole}
              onUpload={handleUpload}
              onOpenDocument={handleOpenDocument}
              onArchiveDocument={handleArchive}
              onDeleteDocument={async (id) => {
                await deleteDocument(id);
                setDocuments(await fetchDocuments());
                setDocumentMessage("Documento eliminado.");
              }}
            />
          )}

          {activeTab === "settings" && <SettingsTab userRole={userRole} />}
        </section>
      </main>

      <DocumentModal
        doc={modalDoc}
        highlightSection={modalSection}
        loading={modalLoading}
        onClose={() => {
          setModalDoc(null);
          setModalLoading(false);
        }}
      />
    </div>
  );
}
