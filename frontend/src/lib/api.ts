import type {
  DocumentDetail,
  DocumentSummary,
  LogisticsSummary,
  OrderRecord,
  SourceCitation,
  SystemHealth,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: init?.body instanceof FormData ? init.headers : {
        "Content-Type": "application/json", ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error(
      "No pudimos comunicarnos con el servidor en este momento. Verifica que los servicios estén activos."
    );
  }

  if (!response.ok) {
    let message = "Ocurrió un problema al procesar tu consulta.";
    try {
      const data = (await response.json()) as { message?: string };
      if (data.message) {
        message = data.message;
      }
    } catch {
      // Mantener mensaje amigable por defecto
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<SystemHealth> {
  try {
    return await apiFetch<SystemHealth>("/health");
  } catch {
    return { status: "degraded" };
  }
}

export async function sendChatMessage(message: string, sessionId: string) {
  return apiFetch<{
    sessionId: string;
    answer: string;
    intent: "policies" | "orders" | "logistics";
    mode: "demo" | "llm";
    sources: SourceCitation[];
    escalated: boolean;
    escalation_reason?: string | null;
    order_data?: OrderRecord | null;
    metrics_data?: LogisticsSummary | null;
  }>("/api/chat", {
    method: "POST",
    body: JSON.stringify({ message, sessionId }),
  });
}

export async function fetchOrderByCode(code: string): Promise<OrderRecord> {
  return apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export async function fetchLogisticsMetrics(): Promise<LogisticsSummary> {
  return apiFetch<LogisticsSummary>("/api/metrics");
}

export async function fetchDocuments(): Promise<DocumentSummary[]> {
  const data = await apiFetch<{ documents: DocumentSummary[] }>("/api/documents");
  return data.documents;
}

export async function fetchDocumentDetail(slug: string): Promise<DocumentDetail> {
  return apiFetch<DocumentDetail>(`/api/documents/${encodeURIComponent(slug)}`);
}

export async function uploadDocument(file: File, replaceId?: number): Promise<DocumentDetail> {
  const form = new FormData(); form.append("file", file);
  return apiFetch<DocumentDetail>(replaceId ? `/api/documents/${replaceId}` : "/api/documents", {
    method: replaceId ? "PUT" : "POST", body: form,
  });
}

export async function deleteDocument(id: number): Promise<void> {
  await apiFetch<void>(`/api/documents/${id}`, { method: "DELETE" });
}

export async function createEscalation(params: {
  sessionId: string;
  reason: string;
  orderCode?: string;
}) {
  return apiFetch<{ ticketCode: string; status: string; message: string }>(
    "/api/escalations",
    {
      method: "POST",
      body: JSON.stringify(params),
    }
  );
}
