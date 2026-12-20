import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import { AiServiceError, type AiClient } from "./aiClient.js";
import type { ApiConfig } from "./config.js";
import { DatabaseError, type ConversationStore } from "./db.js";

export interface AppDependencies {
  config: ApiConfig;
  store: ConversationStore;
  aiClient: AiClient;
}

const ORDER_CODE_REGEX = /^LYX-\d{3,6}$/i;

export function buildApp(deps: AppDependencies): FastifyInstance {
  const { config, store, aiClient } = deps;
  const app = Fastify({ logger: false });

  app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "OPTIONS"],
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
      .max(
        config.maxMessageLength,
        `El mensaje no puede superar los ${config.maxMessageLength} caracteres.`
      ),
    sessionId: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[a-zA-Z0-9_-]+$/, "Formato de sesión inválido.")
      .optional(),
  });

  const escalationBodySchema = z.object({
    sessionId: z.string().trim().min(3).max(100).optional(),
    reason: z.string().trim().min(3).max(400),
    orderCode: z.string().trim().max(32).optional(),
  });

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
      documentsIndexed: aiStatus?.documents_indexed ?? 0,
    });
  });

  app.post("/api/chat", async (request, reply) => {
    const parsed = chatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "validation_error",
        message: parsed.error.issues[0]?.message ?? "Solicitud inválida.",
      });
    }

    const sessionId = parsed.data.sessionId ?? "sesion-demo";
    const conversationId = await store.ensureConversation(sessionId);
    const previousMessages = await store.getMessages(sessionId, 10);

    await store.saveMessage({
      conversationId,
      role: "user",
      content: parsed.data.message,
    });

    const aiResponse = await aiClient.chat({
      message: parsed.data.message,
      session_id: sessionId,
      history: previousMessages.map((m) => ({ role: m.role, content: m.content })),
    });

    await store.saveMessage({
      conversationId,
      role: "assistant",
      content: aiResponse.answer,
      intent: aiResponse.intent,
      sources: aiResponse.sources,
      escalated: aiResponse.escalated,
    });

    return reply.send({
      sessionId,
      ...aiResponse,
    });
  });

  app.get("/api/conversations/:sessionId", async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    if (!/^[a-zA-Z0-9_-]{3,100}$/.test(sessionId)) {
      return reply.status(400).send({
        error: "validation_error",
        message: "Identificador de sesión inválido.",
      });
    }

    const messages = await store.getMessages(sessionId, 50);
    return reply.send({ sessionId, messages });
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

    const order = await aiClient.getOrder(normalized);
    if (!order) {
      return reply.status(404).send({
        error: "order_not_found",
        message: `No se encontró el pedido ficticio ${normalized}.`,
      });
    }

    return reply.send(order);
  });

  app.get("/api/metrics", async (_request, reply) => {
    // El panel es una consulta SQL directa; no depende de que el servicio LLM esté disponible.
    const metrics = await store.getMetrics();
    return reply.send(metrics);
  });

  app.get("/api/documents", async (_request, reply) => {
    const documents = await aiClient.listDocuments();
    return reply.send({ documents });
  });

  app.get("/api/documents/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    if (!/^[a-zA-Z0-9_-]{2,120}$/.test(slug)) {
      return reply.status(400).send({
        error: "validation_error",
        message: "Identificador de documento inválido.",
      });
    }

    const doc = await aiClient.getDocument(slug);
    if (!doc) {
      return reply.status(404).send({
        error: "document_not_found",
        message: "Documento de demostración no encontrado.",
      });
    }

    return reply.send(doc);
  });

  app.post("/api/documents", async (request, reply) => {
    const file = await request.file();
    if (!file || file.mimetype !== "application/pdf") {
      return reply.status(400).send({ error: "validation_error", message: "Selecciona un archivo PDF." });
    }
    const bytes = await file.toBuffer();
    return reply.status(201).send(await aiClient.uploadDocument(bytes, file.filename));
  });

  app.put("/api/documents/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const file = await request.file();
    if (!/^\d+$/.test(id) || !file || file.mimetype !== "application/pdf") {
      return reply.status(400).send({ error: "validation_error", message: "Selecciona un PDF y un documento válido." });
    }
    return reply.send(await aiClient.replaceDocument(Number(id), await file.toBuffer(), file.filename));
  });

  app.delete("/api/documents/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^\d+$/.test(id)) return reply.status(400).send({ error: "validation_error", message: "Documento inválido." });
    await aiClient.deleteDocument(Number(id));
    return reply.status(204).send();
  });

  app.post("/api/escalations", async (request, reply) => {
    const parsed = escalationBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "validation_error",
        message: parsed.error.issues[0]?.message ?? "Datos de escalamiento inválidos.",
      });
    }

    const ticketCode = `ESC-DEMO-${Math.floor(1000 + Math.random() * 9000)}`;
    if (parsed.data.sessionId) {
      const conversationId = await store.ensureConversation(parsed.data.sessionId);
      await store.saveMessage({
        conversationId,
        role: "assistant",
        content: `Solicitud de escalamiento registrada en modo demostración (${ticketCode}). Motivo: ${parsed.data.reason}`,
        escalated: true,
      });
    }

    return reply.status(201).send({
      ticketCode,
      status: "registrado_en_demostracion",
      message:
        "Tu solicitud fue registrada como escalamiento de demostración. En un entorno productivo, sería derivada a un agente humano.",
    });
  });

  return app;
}
