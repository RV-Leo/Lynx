import type {
  AiHealthResponse,
  ChatResponsePayload,
  DocumentDetail,
  DocumentSummary,
  DocumentVersionSummary,
  LogisticsSummary,
  OrderRecord,
  PendingActionConfirmation,
} from "./types.js";

export class AiServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = "AiServiceError";
    this.statusCode = statusCode;
  }
}

export interface ChatRequestInput {
  message: string;
  session_id: string;
  tenant_id?: string;
  channel?: "admin" | "widget" | "api";
  history: Array<{ role: "user" | "assistant" | "tool" | "system"; content: string }>;
  confirm_action?: PendingActionConfirmation | null;
}

export interface AiClient {
  health(): Promise<AiHealthResponse>;
  chat(payload: ChatRequestInput): Promise<ChatResponsePayload>;
  chatStream(payload: ChatRequestInput): Promise<Response>;
  getOrder(code: string, tenantId?: string): Promise<OrderRecord | null>;
  getMetrics(tenantId?: string): Promise<LogisticsSummary>;
  listDocuments(tenantId?: string): Promise<DocumentSummary[]>;
  getDocument(slug: string, tenantId?: string): Promise<DocumentDetail | null>;
  listDocumentVersions?(ref: string, tenantId?: string): Promise<DocumentVersionSummary[]>;
  uploadDocument(
    file: Buffer,
    filename: string,
    meta?: { title?: string; category?: string; effectiveDate?: string; tenantId?: string }
  ): Promise<DocumentDetail>;
  replaceDocument(
    id: string | number,
    file: Buffer,
    filename: string,
    meta?: { title?: string; category?: string; effectiveDate?: string; tenantId?: string }
  ): Promise<DocumentDetail>;
  archiveDocument?(id: string | number, archived: boolean, tenantId?: string): Promise<DocumentDetail>;
  deleteDocument(id: string | number, tenantId?: string): Promise<void>;
}

export class HttpAiClient implements AiClient {
  constructor(private readonly baseUrl: string, private readonly timeoutMs = 20000) {}

  private tenantHeaders(tenantId?: string): Record<string, string> {
    return tenantId ? { "X-Tenant-Id": tenantId } : {};
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers:
          init?.body instanceof FormData
            ? { ...(init.headers ?? {}) }
            : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      });

      if (response.status === 404) {
        throw new AiServiceError("Recurso no encontrado.", 404);
      }

      if (!response.ok) {
        const text = await response.text();
        throw new AiServiceError(
          `El servicio de IA respondió con error (${response.status}): ${text}`,
          response.status >= 500 ? 503 : response.status
        );
      }

      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof AiServiceError) throw err;
      throw new AiServiceError("El servicio de IA no está disponible en este momento.", 503);
    } finally {
      clearTimeout(timer);
    }
  }

  health(): Promise<AiHealthResponse> {
    return this.request<AiHealthResponse>("/health");
  }

  chat(payload: ChatRequestInput): Promise<ChatResponsePayload> {
    return this.request<ChatResponsePayload>("/chat", {
      method: "POST",
      headers: this.tenantHeaders(payload.tenant_id),
      body: JSON.stringify(payload),
    });
  }

  async chatStream(payload: ChatRequestInput): Promise<Response> {
    const response = await fetch(`${this.baseUrl}/chat/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.tenantHeaders(payload.tenant_id),
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new AiServiceError(`El servicio de IA no pudo abrir el stream (${response.status}).`, 503);
    }
    return response;
  }

  async getOrder(code: string, tenantId?: string): Promise<OrderRecord | null> {
    try {
      return await this.request<OrderRecord>(`/orders/${encodeURIComponent(code)}`, {
        headers: this.tenantHeaders(tenantId),
      });
    } catch (err) {
      if (err instanceof AiServiceError && err.statusCode === 404) return null;
      throw err;
    }
  }

  getMetrics(tenantId?: string): Promise<LogisticsSummary> {
    return this.request<LogisticsSummary>("/metrics", { headers: this.tenantHeaders(tenantId) });
  }

  listDocuments(tenantId?: string): Promise<DocumentSummary[]> {
    return this.request<DocumentSummary[]>("/v1/documents", { headers: this.tenantHeaders(tenantId) });
  }

  async getDocument(slug: string, tenantId?: string): Promise<DocumentDetail | null> {
    try {
      return await this.request<DocumentDetail>(`/v1/documents/${encodeURIComponent(slug)}`, {
        headers: this.tenantHeaders(tenantId),
      });
    } catch (err) {
      if (err instanceof AiServiceError && err.statusCode === 404) return null;
      throw err;
    }
  }

  listDocumentVersions(ref: string, tenantId?: string): Promise<DocumentVersionSummary[]> {
    return this.request<DocumentVersionSummary[]>(`/v1/documents/${encodeURIComponent(ref)}/versions`, {
      headers: this.tenantHeaders(tenantId),
    });
  }

  private upload(
    path: string,
    file: Buffer,
    filename: string,
    method: string,
    meta?: { title?: string; category?: string; effectiveDate?: string; tenantId?: string }
  ): Promise<DocumentDetail> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)], { type: "application/pdf" }), filename);
    if (meta?.title) form.append("title", meta.title);
    if (meta?.category) form.append("category", meta.category);
    if (meta?.effectiveDate) form.append("effective_date", meta.effectiveDate);
    return this.request<DocumentDetail>(path, {
      method,
      body: form,
      headers: this.tenantHeaders(meta?.tenantId),
    });
  }

  uploadDocument(
    file: Buffer,
    filename: string,
    meta?: { title?: string; category?: string; effectiveDate?: string; tenantId?: string }
  ): Promise<DocumentDetail> {
    return this.upload("/v1/documents", file, filename, "POST", meta);
  }

  replaceDocument(
    id: string | number,
    file: Buffer,
    filename: string,
    meta?: { title?: string; category?: string; effectiveDate?: string; tenantId?: string }
  ): Promise<DocumentDetail> {
    return this.upload(`/v1/documents/${encodeURIComponent(String(id))}`, file, filename, "PUT", meta);
  }

  archiveDocument(id: string | number, archived: boolean, tenantId?: string): Promise<DocumentDetail> {
    return this.request<DocumentDetail>(
      `/v1/documents/${encodeURIComponent(String(id))}/archive?archived=${archived ? "true" : "false"}`,
      { method: "POST", headers: this.tenantHeaders(tenantId) }
    );
  }

  deleteDocument(id: string | number, tenantId?: string): Promise<void> {
    return this.request<void>(`/v1/documents/${encodeURIComponent(String(id))}`, {
      method: "DELETE",
      headers: this.tenantHeaders(tenantId),
    });
  }
}
