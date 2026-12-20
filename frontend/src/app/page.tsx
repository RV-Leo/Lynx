"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  FileText,
  LifeBuoy,
  MessageSquare,
  Package,
  Plus,
  Send,
  Sparkles,
} from "lucide-react";
import { DocumentModal } from "@/components/DocumentModal";
import { LogisticsPanel } from "@/components/LogisticsPanel";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import {
  createEscalation,
  fetchDocumentDetail,
  fetchDocuments,
  fetchHealth,
  fetchLogisticsMetrics,
  sendChatMessage,
  uploadDocument,
  deleteDocument,
} from "@/lib/api";
import type {
  ChatMessage,
  DocumentDetail,
  DocumentSummary,
  LogisticsSummary,
  SystemHealth,
} from "@/lib/types";

type ActiveTab = "chat" | "orders" | "logistics" | "docs";

const EXAMPLE_QUESTIONS = [
  "¿Cuántos días tengo para cambiar una prenda o devolver un producto?",
  "¿En qué horario hacen las entregas a domicilio?",
  "Mi pedido llegó golpeado y roto, ¿qué debo hacer y qué fotos necesito?",
  "¿Cuál es el estado de mi pedido LYX-1001?",
  "¿Cuántos pedidos pendientes, retrasos e incidencias hay hoy?",
  "¿Aceptan pagos con criptomonedas o millas de aerolíneas?",
];

function createSessionId(): string {
  return `lynx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [sessionId, setSessionId] = useState<string>("lynx-sesion-demo");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [health, setHealth] = useState<SystemHealth>({ status: "ok" });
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

  async function handleSend(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    setChatError(null);
    if (!textOverride) setInput("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString("es-PE", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const res = await sendChatMessage(text, sessionId);
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer,
        intent: res.intent,
        sources: res.sources,
        escalated: res.escalated,
        escalationReason: res.escalation_reason,
        orderData: res.order_data,
        metricsData: res.metrics_data,
        timestamp: new Date().toLocaleTimeString("es-PE", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setSending(false);
    }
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

  async function handleUpload(file: File, replaceId?: number) {
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) {
      setDocumentMessage("Solo se aceptan archivos PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setDocumentMessage("El PDF supera el máximo permitido de 10 MB.");
      return;
    }
    setDocumentBusy(true); setDocumentMessage("Indexando PDF…");
    try {
      await uploadDocument(file, replaceId);
      setDocuments(await fetchDocuments()); setDocumentMessage("Documento indexado y listo para consulta.");
    } catch (error) { setDocumentMessage(error instanceof Error ? error.message : "No se pudo indexar el PDF."); }
    finally { setDocumentBusy(false); }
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
          content: `Escalamiento registrado con código **${res.ticketCode}**. ${res.message}`,
          timestamp: new Date().toLocaleTimeString("es-PE", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setEscalatingId(null);
    }
  }

  function handleNewConversation() {
    setMessages([]);
    setChatError(null);
    setSessionId(createSessionId());
    setActiveTab("chat");
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* Aviso permanente de demostración */}
      <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-center text-xs font-medium text-amber-200">
        Demostración con información y pedidos ficticios; no es un canal oficial de atención
      </div>

      {/* Barra superior estilo GitHub / Orca */}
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
              onClick={() => setActiveTab("chat")}
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              label="Asistente"
            />
            <TabButton
              active={activeTab === "orders"}
              onClick={() => setActiveTab("orders")}
              icon={<Package className="h-3.5 w-3.5" />}
              label="Pedidos"
            />
            <TabButton
              active={activeTab === "logistics"}
              onClick={() => setActiveTab("logistics")}
              icon={<BarChart3 className="h-3.5 w-3.5" />}
              label="Logística"
            />
            <TabButton
              active={activeTab === "docs"}
              onClick={() => setActiveTab("docs")}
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

      {/* Contenido principal */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-5">
        {/* Rail lateral en desktop */}
        <aside className="hidden w-80 shrink-0 flex-col gap-4 lg:flex">
          <button
            onClick={handleNewConversation}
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
                  <div className="mt-0.5 font-mono text-base font-bold text-sky-300">
                    {metrics.latest_metric.pending_orders}
                  </div>
                </div>
                <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                  <span className="text-zinc-400">Con retraso</span>
                  <div className="mt-0.5 font-mono text-base font-bold text-amber-300">
                    {metrics.latest_metric.delayed_orders}
                  </div>
                </div>
                <div className="rounded-lg border border-borderSubtle bg-elevated p-2.5">
                  <span className="text-zinc-400">En ruta</span>
                  <div className="mt-0.5 font-mono text-base font-bold text-cyan-300">
                    {metrics.latest_metric.in_transit_orders}
                  </div>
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

        {/* Área principal según pestaña */}
        <section className="flex min-w-0 flex-1 flex-col">
          {activeTab === "chat" && (
            <div className="flex h-[calc(100vh-11.5rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
              {/* Historial de mensajes */}
              <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                {messages.length === 0 ? (
                  <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center">
                    <div className="mb-4 flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-borderSubtle bg-white p-1 shadow-lg">
                      <img
                        src="/lynx-logo.png"
                        alt="Lynx"
                        className="h-full w-full scale-110 object-contain"
                      />
                    </div>
                    <h1 className="text-xl font-semibold tracking-tight text-white">
                      ¿En qué te ayudo hoy?
                    </h1>
                    <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-400">
                      Consulta políticas de cambios, devoluciones y entregas con fuentes
                      verificables, rastrea pedidos ficticios (
                      <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[11px] text-cyan-300">
                        LYX-XXXX
                      </code>
                      ) o revisa indicadores logísticos.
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
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 transition group-hover:text-cyan-300" />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === "user" ? "items-end" : "items-start"
                      }`}
                    >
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

                        {/* Tarjeta de pedido si aplica */}
                        {msg.orderData && (
                          <div className="mt-3 rounded-xl border border-borderSubtle bg-surface p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-white">
                                {msg.orderData.code}
                              </span>
                              <OrderStatusBadge status={msg.orderData.status} />
                            </div>
                            <p className="mt-1.5 text-zinc-400">
                              Distrito: {msg.orderData.district} · Est.:{" "}
                              {msg.orderData.estimated_delivery ?? "Por confirmar"}
                            </p>
                          </div>
                        )}

                        {/* Fuentes documentales clicables */}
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
                                  onClick={() =>
                                    void handleOpenDocument(
                                      src.document_slug,
                                      src.section_title
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-2.5 py-1 text-left text-[11px] text-cyan-200 transition hover:border-cyan-500/50 hover:bg-canvas"
                                >
                                  <span className="font-medium">
                                    {src.document_title.replace(
                                      " (Contenido de Demostración)",
                                      ""
                                    )}
                                  </span>
                                  <span className="text-zinc-500">·</span>
                                  <span className="text-zinc-300">
                                    {src.section_title}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Opción de escalamiento */}
                        {msg.escalated && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                            <div className="flex items-center gap-2">
                              <LifeBuoy className="h-4 w-4 shrink-0 text-amber-300" />
                              <span>
                                ¿Necesitas ayuda de un agente humano con este caso?
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={escalatingId === msg.id}
                              onClick={() => void handleEscalate(msg)}
                              className="rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-50"
                            >
                              {escalatingId === msg.id
                                ? "Escalando..."
                                : "Escalar consulta"}
                            </button>
                          </div>
                        )}
                      </div>
                      <span className="mt-1 px-1 text-[10px] text-zinc-500">
                        {msg.role === "user" ? "Tú" : "Lynx"} · {msg.timestamp}
                      </span>
                    </div>
                  ))
                )}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <Sparkles className="h-4 w-4 animate-spin text-cyan-400" />
                    <span>Lynx está verificando fuentes y herramientas...</span>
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

              {/* Barra de entrada */}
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
                    placeholder="Pregunta sobre devoluciones, entregas, pedido LYX-1001 o indicadores..."
                    className="w-full rounded-xl border border-borderSubtle bg-canvas px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-cyan-500/60"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === "orders" && (
            <div className="mx-auto w-full max-w-2xl">
              <OrderTrackerCard />
            </div>
          )}

          {activeTab === "logistics" && (
            <LogisticsPanel
              summary={metrics}
              loading={metricsLoading}
              error={metricsError}
              onRefresh={() => void loadMetrics()}
            />
          )}

          {activeTab === "docs" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Documentos de Demostración
                </h2>
                <p className="text-xs text-zinc-400">
                  Contenido ficticio indexado para consultas de políticas y procedimientos.
                </p>
              </div>
              <label
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files?.[0]; if (file && !documentBusy) void handleUpload(file); }}
                className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-cyan-500/40 bg-surface p-5 text-sm text-cyan-200 hover:bg-elevated"
              >
                {documentBusy ? "Indexando documento…" : "＋ Agregar archivo PDF: seleccionar o arrastrar aquí (máximo 10 MB)"}
                <input className="sr-only" type="file" accept="application/pdf,.pdf" disabled={documentBusy}
                  onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleUpload(file); event.currentTarget.value = ""; }} />
              </label>
              {documentMessage && <p role="status" className="text-xs text-zinc-300">{documentMessage}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                {documents.map((doc) => (
                  <div
                    key={doc.slug}
                    className="flex items-start gap-3 rounded-xl border border-borderSubtle bg-surface p-4 text-left"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium text-white">
                        {doc.title}
                      </h3>
                      <span className="mt-1 inline-block rounded bg-elevated px-2 py-0.5 text-[11px] text-zinc-400">
                        {doc.category} · {doc.status} · {doc.page_count} pág.
                      </span>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button onClick={() => void handleOpenDocument(doc.slug)} className="text-xs text-cyan-300">Ver</button>
                        {!doc.is_demo && <>
                          <label className="cursor-pointer text-xs text-zinc-300">Reemplazar<input className="sr-only" type="file" accept="application/pdf,.pdf" onChange={(e) => { const f=e.target.files?.[0]; if(f) void handleUpload(f,doc.id); e.currentTarget.value=""; }} /></label>
                          <button className="text-xs text-rose-300" onClick={async () => { if (window.confirm("¿Eliminar este documento?")) { await deleteDocument(doc.id); setDocuments(await fetchDocuments()); } }}>Eliminar</button>
                        </>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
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

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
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
