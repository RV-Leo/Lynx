import type {
  AiHealthResponse,
  ChatResponsePayload,
  DocumentDetail,
  DocumentSummary,
  LogisticsSummary,
  OrderRecord,
} from "./types.js";

export class AiServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = "AiServiceError";
    this.statusCode = statusCode;
  }
}

export interface AiClient {
  health(): Promise<AiHealthResponse>;
  chat(payload: {
    message: string;
    session_id: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
  }): Promise<ChatResponsePayload>;
  getOrder(code: string): Promise<OrderRecord | null>;
  getMetrics(): Promise<LogisticsSummary>;
  listDocuments(): Promise<DocumentSummary[]>;
  getDocument(slug: string): Promise<DocumentDetail | null>;
  uploadDocument(file: Buffer, filename: string): Promise<DocumentDetail>;
  replaceDocument(id: number, file: Buffer, filename: string): Promise<DocumentDetail>;
  deleteDocument(id: number): Promise<void>;
}

export class HttpAiClient implements AiClient {
  constructor(private readonly baseUrl: string, private readonly timeoutMs = 15000) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: init?.body instanceof FormData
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
      if (err instanceof AiServiceError) {
        throw err;
      }
      throw new AiServiceError(
        "El servicio de IA no está disponible en este momento.",
        503
      );
    } finally {
      clearTimeout(timer);
    }
  }

  health(): Promise<AiHealthResponse> {
    return this.request<AiHealthResponse>("/health");
  }

  chat(payload: {
    message: string;
    session_id: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
  }): Promise<ChatResponsePayload> {
    return this.request<ChatResponsePayload>("/chat", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async getOrder(code: string): Promise<OrderRecord | null> {
    try {
      return await this.request<OrderRecord>(`/orders/${encodeURIComponent(code)}`);
    } catch (err) {
      if (err instanceof AiServiceError && err.statusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  getMetrics(): Promise<LogisticsSummary> {
    return this.request<LogisticsSummary>("/metrics");
  }

  listDocuments(): Promise<DocumentSummary[]> {
    return this.request<DocumentSummary[]>("/documents");
  }

  async getDocument(slug: string): Promise<DocumentDetail | null> {
    try {
      return await this.request<DocumentDetail>(`/documents/${encodeURIComponent(slug)}`);
    } catch (err) {
      if (err instanceof AiServiceError && err.statusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  private upload(path: string, file: Buffer, filename: string, method: string): Promise<DocumentDetail> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)], { type: "application/pdf" }), filename);
    return this.request<DocumentDetail>(path, { method, body: form, headers: {} });
  }

  uploadDocument(file: Buffer, filename: string): Promise<DocumentDetail> {
    return this.upload("/v1/documents", file, filename, "POST");
  }

  replaceDocument(id: number, file: Buffer, filename: string): Promise<DocumentDetail> {
    return this.upload(`/v1/documents/${id}`, file, filename, "PUT");
  }

  deleteDocument(id: number): Promise<void> {
    return this.request<void>(`/v1/documents/${id}`, { method: "DELETE" });
  }
}
