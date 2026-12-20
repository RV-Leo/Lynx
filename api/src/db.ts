import { Pool } from "pg";
import type { IntentType, LogisticsSummary, SourceCitation, StoredMessage } from "./types.js";

export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseError";
  }
}

export interface ConversationStore {
  checkConnection(): Promise<boolean>;
  getMetrics(): Promise<LogisticsSummary>;
  ensureConversation(sessionId: string): Promise<number>;
  getMessages(sessionId: string, limit?: number): Promise<StoredMessage[]>;
  saveMessage(params: {
    conversationId: number;
    role: "user" | "assistant";
    content: string;
    intent?: IntentType | null;
    sources?: SourceCitation[];
    escalated?: boolean;
  }): Promise<void>;
  close(): Promise<void>;
}

export class PostgresConversationStore implements ConversationStore {
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 3000,
      max: 10,
    });
  }

  async checkConnection(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  async getMetrics(): Promise<LogisticsSummary> {
    try {
      const [metricResult, incidentResult] = await Promise.all([
        this.pool.query(`
          SELECT metric_date, pending_orders, in_transit_orders, delayed_orders,
                 delivered_today, open_incidents, on_time_rate, notes
          FROM logistics_metrics ORDER BY metric_date DESC LIMIT 1
        `),
        this.pool.query(`
          SELECT id, order_code, category, severity, status, summary, reported_at
          FROM logistics_incidents ORDER BY reported_at DESC, id DESC LIMIT 5
        `),
      ]);
      const latest = metricResult.rows[0];
      return {
        latest_metric: latest ? {
          ...latest,
          pending_orders: Number(latest.pending_orders),
          in_transit_orders: Number(latest.in_transit_orders),
          delayed_orders: Number(latest.delayed_orders),
          delivered_today: Number(latest.delivered_today),
          open_incidents: Number(latest.open_incidents),
          on_time_rate: Number(latest.on_time_rate),
        } : null,
        recent_incidents: incidentResult.rows,
      };
    } catch (err) {
      throw new DatabaseError(`No se pudieron consultar los indicadores logísticos: ${(err as Error).message}`);
    }
  }

  async ensureConversation(sessionId: string): Promise<number> {
    try {
      const result = await this.pool.query<{ id: number }>(
        `
        INSERT INTO conversations (session_id)
        VALUES ($1)
        ON CONFLICT (session_id) DO UPDATE SET session_id = EXCLUDED.session_id
        RETURNING id
        `,
        [sessionId]
      );
      return result.rows[0].id;
    } catch (err) {
      throw new DatabaseError(`No se pudo acceder a la base de datos: ${(err as Error).message}`);
    }
  }

  async getMessages(sessionId: string, limit = 20): Promise<StoredMessage[]> {
    try {
      const result = await this.pool.query<StoredMessage>(
        `
        SELECT m.id, m.role, m.content, m.intent, m.sources, m.escalated, m.created_at
        FROM messages m
        JOIN conversations c ON c.id = m.conversation_id
        WHERE c.session_id = $1
        ORDER BY m.created_at ASC, m.id ASC
        LIMIT $2
        `,
        [sessionId, limit]
      );
      return result.rows;
    } catch (err) {
      throw new DatabaseError(`No se pudo leer el historial: ${(err as Error).message}`);
    }
  }

  async saveMessage(params: {
    conversationId: number;
    role: "user" | "assistant";
    content: string;
    intent?: IntentType | null;
    sources?: SourceCitation[];
    escalated?: boolean;
  }): Promise<void> {
    try {
      await this.pool.query(
        `
        INSERT INTO messages (conversation_id, role, content, intent, sources, escalated)
        VALUES ($1, $2, $3, $4, $5::jsonb, $6)
        `,
        [
          params.conversationId,
          params.role,
          params.content,
          params.intent ?? null,
          JSON.stringify(params.sources ?? []),
          params.escalated ?? false,
        ]
      );
    } catch (err) {
      throw new DatabaseError(`No se pudo guardar el mensaje: ${(err as Error).message}`);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
