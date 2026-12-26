import type {
  AuthUser,
  ClaimRecord,
  ConversationSummary,
  DocumentDetail,
  DocumentSummary,
  LogisticsIncidentRecord,
  LogisticsSummary,
  OrderRecord,
  PendingActionConfirmation,
  QueryTraceRecord,
  SourceCitation,
  SystemHealth,
  TenantSettings,
  ToolExecutionRecord,
  UnansweredGroup,
  UserRole,
} from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

let activeDemoRole: UserRole = "admin";
let activeAccessToken: string | null = null;

export function setDemoRole(role: UserRole) {
  activeDemoRole = role;
}

export function setAccessToken(token: string | null) {
  activeAccessToken = token;
}

function authHeaders(): Record<string, string> {
  if (activeAccessToken) return { Authorization: `Bearer ${activeAccessToken}` };
  return { "X-Demo-Role": activeDemoRole };
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers();
    if (!(init?.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    for (const [name, value] of Object.entries(authHeaders())) {
      headers.set(name, value);
    }
    new Headers(init?.headers).forEach((value, name) => {
      headers.set(name, value);
    });

    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new Error(
      "No pudimos comunicarnos con el servidor. Verifica que la API y la base de datos estén activas."
    );
  }

  if (response.status === 204) return undefined as T;

  if (!response.ok) {
    let message = "Ocurrió un problema al procesar tu solicitud.";
    try {
      const data = (await response.json()) as { message?: string };
      if (data.message) message = data.message;
    } catch {
      // mantener mensaje por defecto
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<SystemHealth> {
  try {
    return await apiFetch<SystemHealth>("/health");
  } catch {
    return { status: "degraded", mode: "demo" };
  }
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser; authMode: "supabase" | "demo" }> {
  return apiFetch("/api/auth/me");
}

export async function sendChatMessage(
  message: string,
  sessionId: string,
  confirmAction?: PendingActionConfirmation
) {
  return apiFetch<{
    sessionId: string;
    answer: string;
    intent: "policies" | "orders" | "logistics" | "claims" | "handoff";
    mode: "demo" | "llm";
    model?: string;
    latency_ms?: number;
    sources: SourceCitation[];
    tool_executions?: ToolExecutionRecord[];
    pending_confirmation?: PendingActionConfirmation | null;
    escalated: boolean;
    escalation_reason?: string | null;
    order_data?: OrderRecord | null;
    metrics_data?: LogisticsSummary | null;
  }>("/api/chat", {
    method: "POST",
    body: JSON.stringify({ message, sessionId, confirmAction }),
  });
}

export async function fetchOrders(params?: { q?: string; status?: string }): Promise<OrderRecord[]> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  if (params?.status) qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const data = await apiFetch<{ orders: OrderRecord[] }>(`/api/orders${suffix}`);
  return data.orders;
}

export async function fetchOrderByCode(code: string): Promise<OrderRecord> {
  return apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export async function fetchLogisticsMetrics(): Promise<LogisticsSummary> {
  return apiFetch<LogisticsSummary>("/api/metrics");
}

export async function fetchIncidents(params?: { status?: string; severity?: string }): Promise<LogisticsIncidentRecord[]> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.severity) qs.set("severity", params.severity);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const data = await apiFetch<{ incidents: LogisticsIncidentRecord[] }>(`/api/incidents${suffix}`);
  return data.incidents;
}

export async function updateIncidentStatus(id: string | number, status: "abierta" | "en_revision" | "resuelta") {
  return apiFetch<LogisticsIncidentRecord>(`/api/incidents/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function fetchClaims(params?: { status?: string; type?: string }): Promise<ClaimRecord[]> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.type) qs.set("type", params.type);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const data = await apiFetch<{ claims: ClaimRecord[] }>(`/api/claims${suffix}`);
  return data.claims;
}

export async function updateClaimStatus(id: string, status: ClaimRecord["status"]) {
  return apiFetch<ClaimRecord>(`/api/claims/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function fetchConversationsAndTraces(): Promise<{
  conversations: ConversationSummary[];
  traces: QueryTraceRecord[];
}> {
  return apiFetch("/api/conversations");
}

export async function fetchConversationMessages(sessionId: string) {
  return apiFetch<{
    sessionId: string;
    messages: Array<{
      id: string | number;
      role: string;
      content: string;
      intent: string | null;
      sources: SourceCitation[];
      tool_calls?: ToolExecutionRecord[];
      escalated: boolean;
      model_used?: string | null;
      latency_ms?: number | null;
      created_at: string;
    }>;
  }>(`/api/conversations/${encodeURIComponent(sessionId)}`);
}

export async function fetchUnansweredGroups(): Promise<UnansweredGroup[]> {
  const data = await apiFetch<{ groups: UnansweredGroup[] }>("/api/unanswered");
  return data.groups;
}

export async function fetchTenantSettings(): Promise<TenantSettings> {
  return apiFetch<TenantSettings>("/api/settings");
}

export async function saveTenantSettings(patch: Partial<TenantSettings>): Promise<TenantSettings> {
  return apiFetch<TenantSettings>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export async function fetchDocuments(): Promise<DocumentSummary[]> {
  const data = await apiFetch<{ documents: DocumentSummary[] }>("/api/documents");
  return data.documents;
}

export async function fetchDocumentDetail(slug: string): Promise<DocumentDetail> {
  return apiFetch<DocumentDetail>(`/api/documents/${encodeURIComponent(slug)}`);
}

export async function uploadDocument(
  file: File,
  options?: { replaceId?: string | number; title?: string; category?: string; effectiveDate?: string }
): Promise<DocumentDetail> {
  const form = new FormData();
  form.append("file", file);
  if (options?.title) form.append("title", options.title);
  if (options?.category) form.append("category", options.category);
  if (options?.effectiveDate) form.append("effectiveDate", options.effectiveDate);
  return apiFetch<DocumentDetail>(
    options?.replaceId ? `/api/documents/${encodeURIComponent(String(options.replaceId))}` : "/api/documents",
    {
      method: options?.replaceId ? "PUT" : "POST",
      body: form,
    }
  );
}

export async function archiveDocument(id: string | number, archived: boolean): Promise<DocumentDetail> {
  return apiFetch<DocumentDetail>(
    `/api/documents/${encodeURIComponent(String(id))}/archive?archived=${archived ? "true" : "false"}`,
    { method: "POST" }
  );
}

export async function deleteDocument(id: string | number): Promise<void> {
  await apiFetch<void>(`/api/documents/${encodeURIComponent(String(id))}`, { method: "DELETE" });
}

export async function createEscalation(params: {
  sessionId: string;
  reason: string;
  orderCode?: string;
}) {
  return apiFetch<{ ticketCode: string; status: string; message: string }>("/api/escalations", {
    method: "POST",
    body: JSON.stringify(params),
  });
}
