import fs from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import { AiServiceError, type AiClient } from "./aiClient.js";
import { getRequestUser, isAllowedWidgetOrigin, maskPiiText, requireAuth } from "./auth.js";
import type { ApiConfig } from "./config.js";
import { DatabaseError, type ConversationStore } from "./db.js";

export interface AppDependencies {
  config: ApiConfig;
  store: ConversationStore;
  aiClient: AiClient;
}

const ORDER_CODE_REGEX = /^LYX-\d{3,6}$/i;
const SESSION_REGEX = /^[a-zA-Z0-9_-]{3,120}$/;

type WidgetTenantResolution =
  | {
      ok: true;
      tenant: NonNullable<Awaited<ReturnType<ConversationStore["getTenantByPublicKey"]>>>;
    }
  | {
      ok: false;
      error: { status: number; code: string; message: string };
    };

function loadWidgetSource(): string {
  const candidates = [
    path.resolve(process.cwd(), "../widget/lynx-widget.js"),
    path.resolve(process.cwd(), "widget/lynx-widget.js"),
    path.resolve(process.cwd(), "../frontend/public/widget.js"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf-8");
  }
  return "console.error('Lynx widget script no encontrado.');";
}

export function buildApp(deps: AppDependencies): FastifyInstance {
  const { config, store, aiClient } = deps;
  const app = Fastify({ logger: false });
  const widgetScriptCache = loadWidgetSource();

  // Contenedor simple de rate-limit por (clave pública + IP) para el widget
  const widgetHits = new Map<string, { count: number; resetAt: number }>();

  function checkWidgetRateLimit(key: string, ip: string): boolean {
    const bucketKey = `${key}:${ip}`;
    const now = Date.now();
    const entry = widgetHits.get(bucketKey);
    if (!entry || now > entry.resetAt) {
      widgetHits.set(bucketKey, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (entry.count >= config.widgetRateLimitMax) return false;
    entry.count += 1;
    return true;
  }

  app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Lynx-Key", "X-Demo-Role"],
  });

  app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: "1 minute",
  });
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  const chatBodySchema = z.object({
    message: z
      .string()
      .trim()
      .min(1, "El mensaje no puede estar vacío.")
      .max(config.maxMessageLength, `El mensaje no puede superar los ${config.maxMessageLength} caracteres.`),
    sessionId: z.string().trim().regex(SESSION_REGEX, "Formato de sesión inválido.").optional(),
    confirmAction: z
      .object({
        action_id: z.string().min(3).max(80),
        tool_name: z.enum(["crear_reclamo", "derivar_a_humano"]),
        summary: z.string().max(400),
        arguments: z.record(z.unknown()),
      })
      .optional(),
  });

  const escalationBodySchema = z.object({
    sessionId: z.string().trim().min(3).max(120).optional(),
    reason: z.string().trim().min(3).max(400),
    orderCode: z.string().trim().max(32).optional(),
  });

  const settingsPatchSchema = z.object({
    assistant_name: z.string().trim().min(2).max(80).optional(),
    assistant_tone: z.string().trim().min(2).max(80).optional(),
    welcome_message: z.string().trim().min(5).max(400).optional(),
    primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    secondary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    background_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    allowed_domains: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    escalation_threshold: z.number().min(0.05).max(0.95).optional(),
  });

  const requireStaff = requireAuth(config, store, ["admin", "agent"]);
  const requireAdmin = requireAuth(config, store, ["admin"]);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DatabaseError) {
      return reply.status(503).send({
        error: "database_unavailable",
        message: "La base de datos no está disponible en este momento. Inténtalo nuevamente en unos minutos.",
      });
    }
    if (error instanceof AiServiceError) {
      return reply.status(error.statusCode).send({
        error: error.statusCode === 404 ? "not_found" : "ai_service_unavailable",
        message: error.message,
      });
    }
    if ((error as { statusCode?: number }).statusCode === 429) {
      return reply.status(429).send({
        error: "rate_limit_exceeded",
        message: "Has enviado demasiadas consultas seguidas. Espera un momento antes de continuar.",
      });
    }
    return reply.status(500).send({
      error: "internal_error",
      message: "Ocurrió un error inesperado al procesar tu solicitud.",
    });
  });

  // ---- Salud y script del widget ----
  app.get("/health", async (_request, reply) => {
    const dbOk = await store.checkConnection();
    let aiOk = false;
    let aiStatus = null;
    try {
      aiStatus = await aiClient.health();
      aiOk = aiStatus.status === "ok";
    } catch {
      aiOk = false;
    }
    const overallOk = dbOk && aiOk;
    return reply.status(overallOk ? 200 : 503).send({
      status: overallOk ? "ok" : "degraded",
      services: {
        api: "ok",
        database: dbOk ? "connected" : "unavailable",
        aiService: aiOk ? "connected" : "unavailable",
      },
      mode: aiStatus?.mode ?? "demo",
      llmProvider: aiStatus?.llm_provider ?? "demo",
      llmModel: aiStatus?.llm_model ?? "demo",
      embeddingProvider: aiStatus?.embedding_provider ?? "local",
      embeddingModel: aiStatus?.embedding_model ?? "local-hash-384",
      storageBackend: aiStatus?.storage_backend ?? "local",
      authMode: config.adminAuthMode,
      documentsIndexed: aiStatus?.documents_indexed ?? 0,
    });
  });

  app.get("/widget.js", async (_request, reply) => {
    return reply
      .header("Content-Type", "application/javascript; charset=utf-8")
      .header("Cache-Control", "public, max-age=300")
      .send(widgetScriptCache);
  });

  // ---- Catálogo público para la tienda demo ----
  app.get("/api/public/store", async (request, reply) => {
    const key = String((request.query as { key?: string }).key ?? "").trim();
    const tenant = key ? await store.getTenantByPublicKey(key) : await store.getTenantSettings(config.defaultTenantId);
    if (!tenant) {
      return reply.status(404).send({ error: "tenant_not_found", message: "Tienda no encontrada." });
    }
    const products = await store.listProducts(tenant.id);
    return reply.send({
      business: {
        name: tenant.name,
        industry: tenant.industry,
        publicKey: tenant.public_key,
        assistantName: tenant.assistant_name,
        primaryColor: tenant.primary_color,
        secondaryColor: tenant.secondary_color,
        backgroundColor: tenant.background_color,
        isDemo: tenant.is_demo,
      },
      products,
    });
  });

  // ---- Endpoints públicos del Widget (solo chatear, clave pública + dominio + rate limit) ----
  async function resolveWidgetTenant(
    key: string | undefined,
    origin: string | undefined,
    ip: string
  ): Promise<WidgetTenantResolution> {
    if (!key) {
      return {
        ok: false,
        error: { status: 401, code: "missing_key", message: "Falta la clave pública del widget (data-key)." },
      };
    }
    if (!checkWidgetRateLimit(key, ip)) {
      return {
        ok: false,
        error: {
          status: 429,
          code: "rate_limit_exceeded",
          message: "Límite de mensajes por minuto alcanzado. Intenta en unos segundos.",
        },
      };
    }
    const tenant = await store.getTenantByPublicKey(key);
    if (!tenant) {
      return {
        ok: false,
        error: { status: 401, code: "invalid_key", message: "Clave pública del widget inválida." },
      };
    }
    if (!isAllowedWidgetOrigin(origin, tenant.allowed_domains)) {
      return {
        ok: false,
        error: {
          status: 403,
          code: "domain_not_allowed",
          message: "Este dominio no está autorizado para usar el widget.",
        },
      };
    }
    return { ok: true, tenant };
  }

  app.get("/api/widget/config", async (request, reply) => {
    const key = String((request.query as { key?: string }).key ?? request.headers["x-lynx-key"] ?? "").trim();
    const resolved = await resolveWidgetTenant(key, request.headers.origin, request.ip);
    if (!resolved.ok) {
      return reply.status(resolved.error.status).send({ error: resolved.error.code, message: resolved.error.message });
    }
    let mode = "demo";
    try {
      const health = await aiClient.health();
      mode = health.mode;
    } catch {
      mode = "demo";
    }
    const t = resolved.tenant;
    return reply.send({
      assistantName: t.assistant_name,
      businessName: t.name,
      welcomeMessage: t.welcome_message,
      primaryColor: t.primary_color,
      secondaryColor: t.secondary_color,
      backgroundColor: t.background_color,
      mode,
    });
  });

  app.post("/api/widget/chat", async (request, reply) => {
    const key = String(request.headers["x-lynx-key"] ?? "").trim();
    const resolved = await resolveWidgetTenant(key, request.headers.origin, request.ip);
    if (!resolved.ok) {
      return reply.status(resolved.error.status).send({ error: resolved.error.code, message: resolved.error.message });
    }
    const parsed = chatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "validation_error", message: parsed.error.issues[0]?.message ?? "Solicitud inválida." });
    }
    const tenant = resolved.tenant;
    const sessionId = parsed.data.sessionId ?? `wg-${Date.now()}`;
    const conversationId = await store.ensureConversation(sessionId, tenant.id, "widget", request.headers.origin);
    const previousMessages = await store.getMessages(sessionId, tenant.id, 10);

    await store.saveMessage({
      tenantId: tenant.id,
      conversationId,
      role: "user",
      content: maskPiiText(parsed.data.message),
    });

    const aiResponse = await aiClient.chat({
      message: parsed.data.message,
      session_id: sessionId,
      tenant_id: tenant.id,
      channel: "widget",
      history: previousMessages.map((m) => ({ role: m.role, content: m.content })),
      confirm_action: parsed.data.confirmAction ?? null,
    });

    await store.saveMessage({
      tenantId: tenant.id,
      conversationId,
      role: "assistant",
      content: aiResponse.answer,
      intent: aiResponse.intent,
      sources: aiResponse.sources,
      toolCalls: aiResponse.tool_executions ?? [],
      escalated: aiResponse.escalated,
      modelUsed: aiResponse.model ?? "demo",
      latencyMs: aiResponse.latency_ms ?? null,
    });

    return reply.send({ sessionId, ...aiResponse });
  });

  app.post("/api/widget/chat/stream", async (request, reply) => {
    const key = String(request.headers["x-lynx-key"] ?? "").trim();
    const resolved = await resolveWidgetTenant(key, request.headers.origin, request.ip);
    if (!resolved.ok) {
      return reply.status(resolved.error.status).send({ error: resolved.error.code, message: resolved.error.message });
    }
    const parsed = chatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "validation_error", message: parsed.error.issues[0]?.message ?? "Solicitud inválida." });
    }
    const tenant = resolved.tenant;
    const sessionId = parsed.data.sessionId ?? `wg-${Date.now()}`;
    const conversationId = await store.ensureConversation(sessionId, tenant.id, "widget", request.headers.origin);
    const previousMessages = await store.getMessages(sessionId, tenant.id, 10);

    await store.saveMessage({
      tenantId: tenant.id,
      conversationId,
      role: "user",
      content: maskPiiText(parsed.data.message),
    });

    const aiResponse = await aiClient.chat({
      message: parsed.data.message,
      session_id: sessionId,
      tenant_id: tenant.id,
      channel: "widget",
      history: previousMessages.map((m) => ({ role: m.role, content: m.content })),
      confirm_action: parsed.data.confirmAction ?? null,
    });

    await store.saveMessage({
      tenantId: tenant.id,
      conversationId,
      role: "assistant",
      content: aiResponse.answer,
      intent: aiResponse.intent,
      sources: aiResponse.sources,
      toolCalls: aiResponse.tool_executions ?? [],
      escalated: aiResponse.escalated,
      modelUsed: aiResponse.model ?? "demo",
      latencyMs: aiResponse.latency_ms ?? null,
    });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": request.headers.origin || "*",
    });
    const words = aiResponse.answer.split(" ");
    for (let i = 0; i < words.length; i += 4) {
      const piece = words.slice(i, i + 4).join(" ") + (i + 4 < words.length ? " " : "");
      reply.raw.write(`event: delta\ndata: ${JSON.stringify({ text: piece })}\n\n`);
    }
    reply.raw.write(`event: done\ndata: ${JSON.stringify({ sessionId, ...aiResponse })}\n\n`);
    reply.raw.end();
    return reply;
  });

  // ---- Sesión autenticada del Admin ----
  app.get("/api/auth/me", { preHandler: requireStaff }, async (request, reply) => {
    return reply.send({ user: getRequestUser(request, config.defaultTenantId), authMode: config.adminAuthMode });
  });

  // ---- Chat de Admin (con persistencia, herramientas y streaming) ----
  app.post("/api/chat", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const parsed = chatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "validation_error",
        message: parsed.error.issues[0]?.message ?? "Solicitud inválida.",
      });
    }

    const sessionId = parsed.data.sessionId ?? "sesion-demo";
    const conversationId = await store.ensureConversation(sessionId, user.tenantId, "admin");
    const previousMessages = await store.getMessages(sessionId, user.tenantId, 10);

    await store.saveMessage({
      tenantId: user.tenantId,
      conversationId,
      role: "user",
      content: parsed.data.message,
    });

    const aiResponse = await aiClient.chat({
      message: parsed.data.message,
      session_id: sessionId,
      tenant_id: user.tenantId,
      channel: "admin",
      history: previousMessages.map((m) => ({ role: m.role, content: m.content })),
      confirm_action: parsed.data.confirmAction ?? null,
    });

    await store.saveMessage({
      tenantId: user.tenantId,
      conversationId,
      role: "assistant",
      content: aiResponse.answer,
      intent: aiResponse.intent,
      sources: aiResponse.sources,
      toolCalls: aiResponse.tool_executions ?? [],
      escalated: aiResponse.escalated,
      modelUsed: aiResponse.model ?? "demo",
      latencyMs: aiResponse.latency_ms ?? null,
    });

    return reply.send({ sessionId, ...aiResponse });
  });

  // ---- Conversaciones y trazabilidad ----
  app.get("/api/conversations", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const [conversations, traces] = await Promise.all([
      store.listConversations(user.tenantId),
      store.listQueryTraces(user.tenantId, 60),
    ]);
    return reply.send({ conversations, traces });
  });

  app.get("/api/conversations/:sessionId", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { sessionId } = request.params as { sessionId: string };
    if (!SESSION_REGEX.test(sessionId)) {
      return reply.status(400).send({ error: "validation_error", message: "Identificador de sesión inválido." });
    }
    const messages = await store.getMessages(sessionId, user.tenantId, 100);
    return reply.send({ sessionId, messages });
  });

  app.get("/api/unanswered", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const groups = await store.listUnansweredGroups(user.tenantId);
    return reply.send({ groups });
  });

  // ---- Pedidos (lista, filtros y detalle con timeline) ----
  app.get("/api/orders", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { q, status } = request.query as { q?: string; status?: string };
    const orders = await store.listOrders(user.tenantId, { q, status });
    return reply.send({ orders });
  });

  app.get("/api/orders/:code", async (request, reply) => {
    const { code } = request.params as { code: string };
    const normalized = code.trim().toUpperCase();
    if (!ORDER_CODE_REGEX.test(normalized)) {
      return reply.status(400).send({
        error: "validation_error",
        message: "El código de pedido debe tener el formato LYX-XXXX (por ejemplo, LYX-1001).",
      });
    }
    const order = await aiClient.getOrder(normalized, config.defaultTenantId);
    if (!order) {
      return reply.status(404).send({
        error: "order_not_found",
        message: `No se encontró el pedido ${normalized}.`,
      });
    }
    return reply.send(order);
  });

  // ---- Logística e incidencias editables ----
  app.get("/api/metrics", async (_request, reply) => {
    const metrics = await store.getMetrics(config.defaultTenantId);
    return reply.send(metrics);
  });

  app.get("/api/incidents", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { status, severity } = request.query as { status?: string; severity?: string };
    const incidents = await store.listIncidents(user.tenantId, { status, severity });
    return reply.send({ incidents });
  });

  app.patch("/api/incidents/:id", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    const parsed = z.object({ status: z.enum(["abierta", "en_revision", "resuelta"]) }).safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "validation_error", message: "Estado de incidencia inválido." });
    }
    const updated = await store.updateIncidentStatus(user.tenantId, id, parsed.data.status);
    if (!updated) return reply.status(404).send({ error: "not_found", message: "Incidencia no encontrada." });
    return reply.send(updated);
  });

  // ---- Reclamos y tickets derivados ----
  app.get("/api/claims", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { status, type } = request.query as { status?: string; type?: string };
    const claims = await store.listClaims(user.tenantId, { status, type });
    return reply.send({ claims });
  });

  app.patch("/api/claims/:id", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    const parsed = z
      .object({ status: z.enum(["abierto", "en_revision", "resuelto", "cerrado"]) })
      .safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "validation_error", message: "Estado de reclamo inválido." });
    }
    const updated = await store.updateClaimStatus(user.tenantId, id, parsed.data.status);
    if (!updated) return reply.status(404).send({ error: "not_found", message: "Reclamo no encontrado." });
    return reply.send(updated);
  });

  // ---- Configuración del asistente y del negocio ----
  app.get("/api/settings", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const settings = await store.getTenantSettings(user.tenantId);
    if (!settings) return reply.status(404).send({ error: "not_found", message: "Negocio no encontrado." });
    return reply.send(settings);
  });

  app.put("/api/settings", { preHandler: requireAdmin }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const parsed = settingsPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "validation_error", message: "Revisa los campos de configuración." });
    }
    const updated = await store.updateTenantSettings(user.tenantId, parsed.data);
    return reply.send(updated);
  });

  // ---- Documentos (lectura staff; mutaciones solo admin) ----
  app.get("/api/documents", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const documents = await aiClient.listDocuments(user.tenantId);
    return reply.send({ documents });
  });

  app.get("/api/documents/:slug", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { slug } = request.params as { slug: string };
    if (!/^[a-zA-Z0-9_-]{2,120}$/.test(slug)) {
      return reply.status(400).send({ error: "validation_error", message: "Identificador de documento inválido." });
    }
    const doc = await aiClient.getDocument(slug, user.tenantId);
    if (!doc) return reply.status(404).send({ error: "document_not_found", message: "Documento no encontrado." });
    return reply.send(doc);
  });

  app.get("/api/documents/:id/versions", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    const versions = aiClient.listDocumentVersions
      ? await aiClient.listDocumentVersions(id, user.tenantId)
      : [];
    return reply.send({ versions });
  });

  app.post("/api/documents", { preHandler: requireAdmin }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const file = await request.file();
    if (!file || file.mimetype !== "application/pdf") {
      return reply.status(400).send({ error: "validation_error", message: "Selecciona un archivo PDF." });
    }
    const bytes = await file.toBuffer();
    const fields = file.fields as Record<string, { value?: string } | undefined>;
    return reply.status(201).send(
      await aiClient.uploadDocument(bytes, file.filename, {
        title: fields?.title?.value,
        category: fields?.category?.value,
        effectiveDate: fields?.effectiveDate?.value,
        tenantId: user.tenantId,
      })
    );
  });

  app.put("/api/documents/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    const file = await request.file();
    if (!file || file.mimetype !== "application/pdf") {
      return reply.status(400).send({ error: "validation_error", message: "Selecciona un PDF válido." });
    }
    const fields = file.fields as Record<string, { value?: string } | undefined>;
    return reply.send(
      await aiClient.replaceDocument(id, await file.toBuffer(), file.filename, {
        title: fields?.title?.value,
        category: fields?.category?.value,
        effectiveDate: fields?.effectiveDate?.value,
        tenantId: user.tenantId,
      })
    );
  });

  app.post("/api/documents/:id/archive", { preHandler: requireAdmin }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    const archived = String((request.query as { archived?: string }).archived ?? "true") !== "false";
    if (!aiClient.archiveDocument) {
      return reply.status(501).send({ error: "not_implemented", message: "Archivado no disponible." });
    }
    return reply.send(await aiClient.archiveDocument(id, archived, user.tenantId));
  });

  app.delete("/api/documents/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const { id } = request.params as { id: string };
    await aiClient.deleteDocument(id, user.tenantId);
    return reply.status(204).send();
  });

  // ---- Escalamiento manual ----
  app.post("/api/escalations", { preHandler: requireStaff }, async (request, reply) => {
    const user = getRequestUser(request, config.defaultTenantId);
    const parsed = escalationBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "validation_error",
        message: parsed.error.issues[0]?.message ?? "Datos de escalamiento inválidos.",
      });
    }

    const ticket = await store.createEscalationTicket({
      tenantId: user.tenantId,
      sessionId: parsed.data.sessionId,
      reason: parsed.data.reason,
      orderCode: parsed.data.orderCode,
    });

    return reply.status(201).send({
      ticketCode: ticket.tracking_code,
      status: ticket.status,
      message: "Tu solicitud fue derivada a la bandeja de agentes humanos.",
    });
  });

  return app;
}
