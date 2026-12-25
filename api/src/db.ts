import { Pool } from "pg";
import type {
  ClaimRecord,
  ConversationSummary,
  IntentType,
  LogisticsIncidentRecord,
  LogisticsSummary,
  OrderRecord,
  ProductRecord,
  QueryTraceRecord,
  SourceCitation,
  StoredMessage,
  TenantSettings,
  ToolExecutionRecord,
  UnansweredGroup,
  UserRole,
} from "./types.js";

export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseError";
  }
}

export interface ConversationStore {
  checkConnection(): Promise<boolean>;
  getUserMembership(userId: string): Promise<{ tenantId: string; role: UserRole; email: string; fullName: string } | null>;
  getTenantByPublicKey(publicKey: string): Promise<TenantSettings | null>;
  getTenantSettings(tenantId: string): Promise<TenantSettings | null>;
  updateTenantSettings(tenantId: string, patch: Partial<TenantSettings>): Promise<TenantSettings>;
  listProducts(tenantId: string): Promise<ProductRecord[]>;
  listOrders(tenantId: string, filters?: { q?: string; status?: string }): Promise<OrderRecord[]>;
  getOrderDetail(tenantId: string, code: string): Promise<OrderRecord | null>;
  getMetrics(tenantId: string): Promise<LogisticsSummary>;
  listIncidents(tenantId: string, filters?: { status?: string; severity?: string }): Promise<LogisticsIncidentRecord[]>;
  updateIncidentStatus(tenantId: string, id: string, status: string): Promise<LogisticsIncidentRecord | null>;
  listClaims(tenantId: string, filters?: { status?: string; type?: string }): Promise<ClaimRecord[]>;
  updateClaimStatus(tenantId: string, id: string, status: string): Promise<ClaimRecord | null>;
  listConversations(tenantId: string): Promise<ConversationSummary[]>;
  listQueryTraces(tenantId: string, limit?: number): Promise<QueryTraceRecord[]>;
  listUnansweredGroups(tenantId: string): Promise<UnansweredGroup[]>;
  ensureConversation(sessionId: string, tenantId: string, channel?: string, originDomain?: string): Promise<string>;
  getMessages(sessionId: string, tenantId: string, limit?: number): Promise<StoredMessage[]>;
  saveMessage(params: {
    tenantId: string;
    conversationId: string;
    role: "user" | "assistant" | "tool" | "system";
    content: string;
    intent?: IntentType | null;
    sources?: SourceCitation[];
    toolCalls?: ToolExecutionRecord[];
    escalated?: boolean;
    modelUsed?: string | null;
    latencyMs?: number | null;
  }): Promise<void>;
  createEscalationTicket(params: {
    tenantId: string;
    sessionId?: string;
    reason: string;
    orderCode?: string;
  }): Promise<ClaimRecord>;
  close(): Promise<void>;
}

export class PostgresConversationStore implements ConversationStore {
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 4000,
      max: 12,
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

  async getUserMembership(userId: string) {
    const res = await this.pool.query(
      `SELECT tenant_id::text, role, email, full_name FROM tenant_users WHERE user_id = $1::uuid AND active = TRUE LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return { tenantId: row.tenant_id, role: row.role as UserRole, email: row.email, fullName: row.full_name };
  }

  private mapTenant(row: Record<string, unknown>): TenantSettings {
    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      industry: String(row.industry ?? ""),
      public_key: String(row.public_key),
      assistant_name: String(row.assistant_name),
      assistant_tone: String(row.assistant_tone),
      welcome_message: String(row.welcome_message),
      primary_color: String(row.primary_color),
      secondary_color: String(row.secondary_color),
      background_color: String(row.background_color),
      allowed_domains: (row.allowed_domains as string[]) ?? [],
      escalation_threshold: Number(row.escalation_threshold ?? 0.3),
      is_demo: Boolean(row.is_demo),
    };
  }

  async getTenantByPublicKey(publicKey: string): Promise<TenantSettings | null> {
    try {
      const res = await this.pool.query(
        `SELECT * FROM tenants WHERE public_key = $1 AND active = TRUE LIMIT 1`,
        [publicKey]
      );
      return res.rows[0] ? this.mapTenant(res.rows[0]) : null;
    } catch (err) {
      throw new DatabaseError(`No se pudo consultar el negocio: ${(err as Error).message}`);
    }
  }

  async getTenantSettings(tenantId: string): Promise<TenantSettings | null> {
    try {
      const res = await this.pool.query(`SELECT * FROM tenants WHERE id = $1::uuid LIMIT 1`, [tenantId]);
      return res.rows[0] ? this.mapTenant(res.rows[0]) : null;
    } catch (err) {
      throw new DatabaseError(`No se pudo leer la configuración: ${(err as Error).message}`);
    }
  }

  async updateTenantSettings(tenantId: string, patch: Partial<TenantSettings>): Promise<TenantSettings> {
    try {
      const res = await this.pool.query(
        `
        UPDATE tenants SET
          assistant_name = COALESCE($2, assistant_name),
          assistant_tone = COALESCE($3, assistant_tone),
          welcome_message = COALESCE($4, welcome_message),
          primary_color = COALESCE($5, primary_color),
          secondary_color = COALESCE($6, secondary_color),
          background_color = COALESCE($7, background_color),
          allowed_domains = COALESCE($8::text[], allowed_domains),
          escalation_threshold = COALESCE($9, escalation_threshold),
          updated_at = NOW()
        WHERE id = $1::uuid
        RETURNING *
        `,
        [
          tenantId,
          patch.assistant_name ?? null,
          patch.assistant_tone ?? null,
          patch.welcome_message ?? null,
          patch.primary_color ?? null,
          patch.secondary_color ?? null,
          patch.background_color ?? null,
          patch.allowed_domains ?? null,
          patch.escalation_threshold ?? null,
        ]
      );
      return this.mapTenant(res.rows[0]);
    } catch (err) {
      throw new DatabaseError(`No se pudo actualizar la configuración: ${(err as Error).message}`);
    }
  }

  async listProducts(tenantId: string): Promise<ProductRecord[]> {
    const res = await this.pool.query(
      `SELECT sku, name, category, description, price_pen, badge, accent_color, stock, warranty_label, return_window_days
       FROM products WHERE tenant_id = $1::uuid AND active = TRUE ORDER BY created_at ASC, sku ASC`,
      [tenantId]
    );
    return res.rows.map((r) => ({ ...r, price_pen: Number(r.price_pen), stock: Number(r.stock), return_window_days: Number(r.return_window_days) }));
  }

  async listOrders(tenantId: string, filters?: { q?: string; status?: string }): Promise<OrderRecord[]> {
    const clauses: string[] = ["o.tenant_id = $1::uuid"];
    const params: unknown[] = [tenantId];
    if (filters?.status && filters.status !== "todos") {
      params.push(filters.status);
      clauses.push(`o.status = $${params.length}`);
    }
    if (filters?.q?.trim()) {
      params.push(`%${filters.q.trim()}%`);
      clauses.push(`(o.code ILIKE $${params.length} OR o.customer_alias ILIKE $${params.length} OR o.district ILIKE $${params.length})`);
    }
    const res = await this.pool.query(
      `
      SELECT o.id::text, o.code, o.customer_alias, o.customer_email_masked, o.customer_phone_masked,
             o.status, o.district, o.address_masked, o.total_pen, o.estimated_delivery,
             o.last_update, o.tracking_note, o.timeline
      FROM orders o
      WHERE ${clauses.join(" AND ")}
      ORDER BY o.last_update DESC, o.code ASC
      `,
      params
    );
    const itemsRes = await this.pool.query(
      `SELECT order_id::text, sku, name, category, qty, unit_price_pen AS price_pen FROM order_items WHERE tenant_id = $1::uuid`,
      [tenantId]
    );
    const itemsByOrder = new Map<string, OrderRecord["items"]>();
    for (const item of itemsRes.rows) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push({ sku: item.sku, name: item.name, category: item.category, qty: Number(item.qty), price_pen: Number(item.price_pen) });
      itemsByOrder.set(item.order_id, list);
    }
    return res.rows.map((r) => ({
      ...r,
      total_pen: Number(r.total_pen),
      items: itemsByOrder.get(r.id) ?? [],
      timeline: r.timeline ?? [],
    }));
  }

  async getOrderDetail(tenantId: string, code: string): Promise<OrderRecord | null> {
    const orders = await this.listOrders(tenantId, { q: code.toUpperCase() });
    const found = orders.find((o) => o.code.toUpperCase() === code.toUpperCase());
    if (!found) return null;
    const incRes = await this.pool.query(
      `SELECT id::text, order_code, category, severity, status, summary, suggested_action, reported_at, resolved_at
       FROM incidents WHERE tenant_id = $1::uuid AND order_code = $2 ORDER BY reported_at DESC`,
      [tenantId, found.code]
    );
    return { ...found, related_incidents: incRes.rows };
  }

  async getMetrics(tenantId: string): Promise<LogisticsSummary> {
    try {
      const [ordersRes, incidentsRes] = await Promise.all([
        this.pool.query(`SELECT status, COUNT(*)::int AS total FROM orders WHERE tenant_id = $1::uuid GROUP BY status`, [tenantId]),
        this.pool.query(
          `SELECT id::text, order_code, category, severity, status, summary, suggested_action, reported_at, resolved_at
           FROM incidents WHERE tenant_id = $1::uuid ORDER BY reported_at DESC`,
          [tenantId]
        ),
      ]);
      const counts = new Map<string, number>();
      let activeTotal = 0;
      for (const r of ordersRes.rows) {
        counts.set(r.status, Number(r.total));
        if (r.status !== "cancelado") activeTotal += Number(r.total);
      }
      const pending = (counts.get("recibido") ?? 0) + (counts.get("en_preparacion") ?? 0) + (counts.get("listo_para_retiro") ?? 0);
      const inTransit = (counts.get("despachado") ?? 0) + (counts.get("en_ruta") ?? 0);
      const delayed = (counts.get("retrasado") ?? 0) + (counts.get("incidencia_reportada") ?? 0);
      const delivered = counts.get("entregado") ?? 0;
      const openInc = incidentsRes.rows.filter((i) => i.status === "abierta" || i.status === "en_revision").length;
      const onTime = activeTotal > 0 ? Math.round(((activeTotal - delayed) / activeTotal) * 1000) / 10 : 100;

      return {
        latest_metric: {
          metric_date: new Date().toISOString().slice(0, 10),
          pending_orders: pending,
          in_transit_orders: inTransit,
          delayed_orders: delayed,
          delivered_today: delivered,
          open_incidents: openInc,
          on_time_rate: onTime,
          notes: "Indicadores calculados dinámicamente desde los pedidos e incidencias del negocio.",
        },
        recent_incidents: incidentsRes.rows,
      };
    } catch (err) {
      throw new DatabaseError(`No se pudieron calcular los indicadores: ${(err as Error).message}`);
    }
  }

  async listIncidents(tenantId: string, filters?: { status?: string; severity?: string }): Promise<LogisticsIncidentRecord[]> {
    const clauses = ["tenant_id = $1::uuid"];
    const params: unknown[] = [tenantId];
    if (filters?.status && filters.status !== "todas") {
      params.push(filters.status);
      clauses.push(`status = $${params.length}`);
    }
    if (filters?.severity && filters.severity !== "todas") {
      params.push(filters.severity);
      clauses.push(`severity = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT id::text, order_code, category, severity, status, summary, suggested_action, reported_at, resolved_at
       FROM incidents WHERE ${clauses.join(" AND ")} ORDER BY reported_at DESC`,
      params
    );
    return res.rows;
  }

  async updateIncidentStatus(tenantId: string, id: string, status: string): Promise<LogisticsIncidentRecord | null> {
    const res = await this.pool.query(
      `UPDATE incidents SET status = $3, resolved_at = CASE WHEN $3 = 'resuelta' THEN NOW() ELSE NULL END, updated_at = NOW()
       WHERE tenant_id = $1::uuid AND id = $2::uuid
       RETURNING id::text, order_code, category, severity, status, summary, suggested_action, reported_at, resolved_at`,
      [tenantId, id, status]
    );
    return res.rows[0] ?? null;
  }

  async listClaims(tenantId: string, filters?: { status?: string; type?: string }): Promise<ClaimRecord[]> {
    const clauses = ["cl.tenant_id = $1::uuid"];
    const params: unknown[] = [tenantId];
    if (filters?.status && filters.status !== "todos") {
      params.push(filters.status);
      clauses.push(`cl.status = $${params.length}`);
    }
    if (filters?.type && filters.type !== "todos") {
      params.push(filters.type);
      clauses.push(`cl.record_type = $${params.length}`);
    }
    const res = await this.pool.query(
      `SELECT cl.id::text, cl.tracking_code, cl.record_type, cl.order_code, cl.conversation_id::text,
              c.session_id, cl.claim_type, cl.status, cl.priority, cl.description,
              cl.conversation_summary, cl.customer_contact_masked, cl.created_at
       FROM claims cl
       LEFT JOIN conversations c ON c.id = cl.conversation_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY cl.created_at DESC`,
      params
    );
    return res.rows;
  }

  async updateClaimStatus(tenantId: string, id: string, status: string): Promise<ClaimRecord | null> {
    const res = await this.pool.query(
      `UPDATE claims SET status = $3, resolved_at = CASE WHEN $3 IN ('resuelto', 'cerrado') THEN NOW() ELSE NULL END, updated_at = NOW()
       WHERE tenant_id = $1::uuid AND id = $2::uuid
       RETURNING id::text, tracking_code, record_type, order_code, conversation_id::text,
                 claim_type, status, priority, description, conversation_summary, customer_contact_masked, created_at`,
      [tenantId, id, status]
    );
    return res.rows[0] ?? null;
  }

  async listConversations(tenantId: string): Promise<ConversationSummary[]> {
    const res = await this.pool.query(
      `
      SELECT c.id::text, c.session_id, c.channel, c.status, c.escalated, c.escalation_reason,
             COUNT(m.id)::int AS message_count,
             COALESCE((SELECT content FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.id DESC LIMIT 1), '') AS last_message,
             c.updated_at
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      WHERE c.tenant_id = $1::uuid
      GROUP BY c.id
      ORDER BY c.updated_at DESC
      LIMIT 50
      `,
      [tenantId]
    );
    return res.rows;
  }

  async listQueryTraces(tenantId: string, limit = 50): Promise<QueryTraceRecord[]> {
    const res = await this.pool.query(
      `SELECT id, question, intent, chunk_ids, sources_snapshot, top_score, model, provider,
              mode, latency_ms, answered, escalated, suggested_topic, created_at
       FROM query_logs WHERE tenant_id = $1::uuid ORDER BY created_at DESC LIMIT $2`,
      [tenantId, limit]
    );
    return res.rows.map((r) => ({ ...r, top_score: Number(r.top_score), latency_ms: Number(r.latency_ms) }));
  }

  async listUnansweredGroups(tenantId: string): Promise<UnansweredGroup[]> {
    const res = await this.pool.query(
      `SELECT COALESCE(suggested_topic, 'Tema por clasificar') AS topic,
              COUNT(*)::int AS count,
              array_agg(DISTINCT question) AS sample_questions,
              MAX(created_at) AS last_asked_at
       FROM query_logs
       WHERE tenant_id = $1::uuid AND answered = FALSE
       GROUP BY COALESCE(suggested_topic, 'Tema por clasificar')
       ORDER BY count DESC, last_asked_at DESC`,
      [tenantId]
    );
    return res.rows.map((r) => ({
      topic: r.topic,
      count: Number(r.count),
      suggested_document: `Crear o ampliar documento: ${r.topic}`,
      sample_questions: (r.sample_questions ?? []).slice(0, 5),
      last_asked_at: r.last_asked_at,
    }));
  }

  async ensureConversation(sessionId: string, tenantId: string, channel = "admin", originDomain?: string): Promise<string> {
    try {
      const result = await this.pool.query<{ id: string }>(
        `
        INSERT INTO conversations (tenant_id, session_id, channel, origin_domain)
        VALUES ($1::uuid, $2, $3, $4)
        ON CONFLICT (tenant_id, session_id) DO UPDATE SET updated_at = NOW()
        RETURNING id::text
        `,
        [tenantId, sessionId, channel, originDomain ?? null]
      );
      return result.rows[0].id;
    } catch (err) {
      throw new DatabaseError(`No se pudo acceder a la base de datos: ${(err as Error).message}`);
    }
  }

  async getMessages(sessionId: string, tenantId: string, limit = 50): Promise<StoredMessage[]> {
    try {
      const result = await this.pool.query<StoredMessage>(
        `
        SELECT m.id, m.role, m.content, m.intent, m.sources, m.tool_calls, m.escalated,
               m.model_used, m.latency_ms, m.created_at
        FROM messages m
        JOIN conversations c ON c.id = m.conversation_id
        WHERE c.tenant_id = $1::uuid AND c.session_id = $2
        ORDER BY m.created_at ASC, m.id ASC
        LIMIT $3
        `,
        [tenantId, sessionId, limit]
      );
      return result.rows;
    } catch (err) {
      throw new DatabaseError(`No se pudo leer el historial: ${(err as Error).message}`);
    }
  }

  async saveMessage(params: {
    tenantId: string;
    conversationId: string;
    role: "user" | "assistant" | "tool" | "system";
    content: string;
    intent?: IntentType | null;
    sources?: SourceCitation[];
    toolCalls?: ToolExecutionRecord[];
    escalated?: boolean;
    modelUsed?: string | null;
    latencyMs?: number | null;
  }): Promise<void> {
    try {
      await this.pool.query(
        `
        INSERT INTO messages (
          tenant_id, conversation_id, role, content, intent, sources, tool_calls,
          escalated, model_used, latency_ms
        )
        VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)
        `,
        [
          params.tenantId,
          params.conversationId,
          params.role,
          params.content,
          params.intent ?? null,
          JSON.stringify(params.sources ?? []),
          JSON.stringify(params.toolCalls ?? []),
          params.escalated ?? false,
          params.modelUsed ?? null,
          params.latencyMs ?? null,
        ]
      );
      if (params.escalated) {
        await this.pool.query(
          `UPDATE conversations SET escalated = TRUE, status = 'derivada', updated_at = NOW() WHERE id = $1::uuid`,
          [params.conversationId]
        );
      }
    } catch (err) {
      throw new DatabaseError(`No se pudo guardar el mensaje: ${(err as Error).message}`);
    }
  }

  async createEscalationTicket(params: {
    tenantId: string;
    sessionId?: string;
    reason: string;
    orderCode?: string;
  }): Promise<ClaimRecord> {
    const trackingCode = `ESC-${Math.floor(1000 + Math.random() * 9000)}`;
    let conversationId: string | null = null;
    if (params.sessionId) {
      conversationId = await this.ensureConversation(params.sessionId, params.tenantId);
    }
    const res = await this.pool.query(
      `
      INSERT INTO claims (
        tenant_id, tracking_code, record_type, order_code, conversation_id,
        claim_type, status, priority, description, conversation_summary
      )
      VALUES ($1::uuid, $2, 'ticket_derivado', $3, $4::uuid, 'derivacion_humana', 'abierto', 'media', $5, $6)
      RETURNING id::text, tracking_code, record_type, order_code, conversation_id::text,
                claim_type, status, priority, description, conversation_summary, customer_contact_masked, created_at
      `,
      [
        params.tenantId,
        trackingCode,
        params.orderCode?.toUpperCase() ?? null,
        conversationId,
        params.reason,
        params.sessionId ? `Escalado desde sesión ${params.sessionId}` : "Escalado manualmente",
      ]
    );
    return res.rows[0];
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
