import { describe, expect, it } from "vitest";
import { AiServiceError, type AiClient } from "../src/aiClient.js";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { DatabaseError, type ConversationStore } from "../src/db.js";
import type {
  AiHealthResponse,
  ChatResponsePayload,
  DocumentDetail,
  DocumentSummary,
  LogisticsSummary,
  OrderRecord,
  StoredMessage,
} from "../src/types.js";

class InMemoryStore implements ConversationStore {
  private sessions = new Map<string, number>();
  private messages = new Map<number, StoredMessage[]>();
  private nextConvId = 1;
  private nextMsgId = 1;

  async checkConnection(): Promise<boolean> {
    return true;
  }

  async getMetrics(): Promise<LogisticsSummary> {
    return createMockAiClient().getMetrics();
  }

  async ensureConversation(sessionId: string): Promise<number> {
    const existing = this.sessions.get(sessionId);
    if (existing) return existing;
    const id = this.nextConvId++;
    this.sessions.set(sessionId, id);
    this.messages.set(id, []);
    return id;
  }

  async getMessages(sessionId: string): Promise<StoredMessage[]> {
    const id = this.sessions.get(sessionId);
    if (!id) return [];
    return this.messages.get(id) ?? [];
  }

  async saveMessage(params: {
    conversationId: number;
    role: "user" | "assistant";
    content: string;
    intent?: "policies" | "orders" | "logistics" | null;
    sources?: ChatResponsePayload["sources"];
    escalated?: boolean;
  }): Promise<void> {
    const list = this.messages.get(params.conversationId) ?? [];
    list.push({
      id: this.nextMsgId++,
      role: params.role,
      content: params.content,
      intent: params.intent ?? null,
      sources: params.sources ?? [],
      escalated: params.escalated ?? false,
      created_at: new Date().toISOString(),
    });
    this.messages.set(params.conversationId, list);
  }

  async close(): Promise<void> {}
}

function createMockAiClient(overrides?: Partial<AiClient>): AiClient {
  return {
    async health(): Promise<AiHealthResponse> {
      return {
        status: "ok",
        database: "connected",
        mode: "demo",
        documents_indexed: 16,
      };
    },
    async chat(): Promise<ChatResponsePayload> {
      return {
        answer: "Tienes 30 días calendario para cambios según la política de demostración.",
        intent: "policies",
        mode: "demo",
        sources: [
          {
            document_slug: "01_cambios_devoluciones_garantias",
            document_title: "Política de Cambios, Devoluciones y Garantías (Contenido de Demostración)",
            section_title: "Plazos para cambios y devoluciones",
            score: 0.82,
            excerpt: "Hasta 30 días calendario desde la recepción del pedido.",
          },
        ],
        escalated: false,
      };
    },
    async getOrder(code: string): Promise<OrderRecord | null> {
      if (code === "LYX-1001") {
        return {
          code: "LYX-1001",
          customer_alias: "Camila Paredes (Demo)",
          status: "en_ruta",
          district: "Miraflores",
          items: [],
          total_pen: 289,
          estimated_delivery: "2026-12-18",
          last_update: "2026-12-17T10:00:00Z",
          tracking_note: "En ruta de reparto.",
        };
      }
      return null;
    },
    async getMetrics(): Promise<LogisticsSummary> {
      return {
        latest_metric: {
          metric_date: "2026-12-17",
          pending_orders: 18,
          in_transit_orders: 24,
          delayed_orders: 4,
          delivered_today: 31,
          open_incidents: 3,
          on_time_rate: 89.5,
          notes: "Datos ficticios.",
        },
        recent_incidents: [],
      };
    },
    async listDocuments(): Promise<DocumentSummary[]> {
      return [];
    },
    async getDocument(): Promise<DocumentDetail | null> {
      return null;
    },
    ...overrides,
  };
}

describe("Lynx API (Fastify)", () => {
  it("valida mensajes vacíos o demasiado largos", async () => {
    const app = buildApp({
      config: loadConfig(),
      store: new InMemoryStore(),
      aiClient: createMockAiClient(),
    });

    const emptyRes = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { message: "   " },
    });
    expect(emptyRes.statusCode).toBe(400);

    const longRes = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { message: "a".repeat(605) },
    });
    expect(longRes.statusCode).toBe(400);
  });

  it("coordina chat y guarda el historial de la sesión", async () => {
    const app = buildApp({
      config: loadConfig(),
      store: new InMemoryStore(),
      aiClient: createMockAiClient(),
    });

    const chatRes = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { message: "¿Cuántos días tengo para cambiar un producto?", sessionId: "sesion-1" },
    });

    expect(chatRes.statusCode).toBe(200);
    const body = chatRes.json();
    expect(body.intent).toBe("policies");
    expect(body.sources).toHaveLength(1);

    const historyRes = await app.inject({
      method: "GET",
      url: "/api/conversations/sesion-1",
    });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json().messages).toHaveLength(2);
  });

  it("consulta pedidos válidos, rechaza formatos inválidos y retorna 404 si no existe", async () => {
    const app = buildApp({
      config: loadConfig(),
      store: new InMemoryStore(),
      aiClient: createMockAiClient(),
    });

    const badFormat = await app.inject({ method: "GET", url: "/api/orders/ABC-123" });
    expect(badFormat.statusCode).toBe(400);

    const okRes = await app.inject({ method: "GET", url: "/api/orders/LYX-1001" });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().status).toBe("en_ruta");

    const missingRes = await app.inject({ method: "GET", url: "/api/orders/LYX-9999" });
    expect(missingRes.statusCode).toBe(404);
  });

  it("devuelve 503 cuando el servicio de IA no está disponible", async () => {
    const app = buildApp({
      config: loadConfig(),
      store: new InMemoryStore(),
      aiClient: createMockAiClient({
        async chat() {
          throw new AiServiceError("El servicio de IA no está disponible.", 503);
        },
      }),
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { message: "Hola" },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("ai_service_unavailable");
  });

  it("mantiene los indicadores logísticos disponibles aunque falle el servicio de IA", async () => {
    const app = buildApp({
      config: loadConfig(),
      store: new InMemoryStore(),
      aiClient: createMockAiClient({
        async getMetrics() { throw new AiServiceError("Servicio IA fuera de línea", 503); },
      }),
    });
    const res = await app.inject({ method: "GET", url: "/api/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.json().latest_metric.pending_orders).toBe(18);
  });

  it("devuelve 503 cuando la base de datos no está disponible", async () => {
    const brokenStore = new InMemoryStore();
    brokenStore.checkConnection = async () => false;
    brokenStore.ensureConversation = async () => {
      throw new DatabaseError("DB caída");
    };

    const app = buildApp({
      config: loadConfig(),
      store: brokenStore,
      aiClient: createMockAiClient(),
    });

    const healthRes = await app.inject({ method: "GET", url: "/health" });
    expect(healthRes.statusCode).toBe(503);
    expect(healthRes.json().services.database).toBe("unavailable");

    const chatRes = await app.inject({
      method: "POST",
      url: "/api/chat",
      payload: { message: "¿Cuáles son las políticas?" },
    });
    expect(chatRes.statusCode).toBe(503);
    expect(chatRes.json().error).toBe("database_unavailable");
  });
});
