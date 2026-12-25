export type IntentType = "policies" | "orders" | "logistics" | "claims" | "handoff";
export type ResponseMode = "demo" | "llm";
export type UserRole = "admin" | "agent";

export interface AuthenticatedUser {
  userId: string;
  email: string;
  fullName: string;
  tenantId: string;
  role: UserRole;
  authMode: "supabase" | "demo";
}

export interface SourceCitation {
  document_slug: string;
  document_title: string;
  section_title: string;
  score: number;
  excerpt: string;
  page_number?: number;
  chunk_id?: number | null;
  version_number?: number;
}

export interface OrderTimelineStep {
  stage: string;
  label: string;
  done: boolean;
  at: string | null;
  note: string;
}

export interface OrderItem {
  sku: string;
  name: string;
  category?: string;
  qty: number;
  price_pen: number;
}

export interface OrderRecord {
  id?: string;
  code: string;
  customer_alias: string;
  customer_email_masked?: string;
  customer_phone_masked?: string;
  status: string;
  district: string;
  address_masked?: string;
  items: OrderItem[];
  total_pen: number;
  estimated_delivery: string | null;
  last_update: string | null;
  tracking_note: string;
  timeline?: OrderTimelineStep[];
  related_incidents?: LogisticsIncidentRecord[];
}

export interface LogisticsMetricRecord {
  metric_date: string;
  pending_orders: number;
  in_transit_orders: number;
  delayed_orders: number;
  delivered_today: number;
  open_incidents: number;
  on_time_rate: number;
  notes: string;
}

export interface LogisticsIncidentRecord {
  id: string | number;
  order_code: string | null;
  category: string;
  severity: "baja" | "media" | "alta" | string;
  status: "abierta" | "en_revision" | "resuelta" | string;
  summary: string;
  suggested_action?: string;
  reported_at: string | null;
  resolved_at?: string | null;
}

export interface LogisticsSummary {
  latest_metric: LogisticsMetricRecord | null;
  recent_incidents: LogisticsIncidentRecord[];
}

export interface ClaimRecord {
  id: string;
  tracking_code: string;
  record_type: "reclamo" | "ticket_derivado";
  order_code: string | null;
  conversation_id: string | null;
  session_id?: string | null;
  claim_type: string;
  status: "abierto" | "en_revision" | "resuelto" | "cerrado";
  priority: "baja" | "media" | "alta";
  description: string;
  conversation_summary: string;
  customer_contact_masked: string;
  created_at: string;
  messages?: StoredMessage[];
}

export interface ProductRecord {
  sku: string;
  name: string;
  category: string;
  description: string;
  price_pen: number;
  badge: string | null;
  accent_color: string;
  stock: number;
  warranty_label: string;
  return_window_days: number;
}

export interface TenantSettings {
  id: string;
  slug: string;
  name: string;
  industry: string;
  public_key: string;
  assistant_name: string;
  assistant_tone: string;
  welcome_message: string;
  primary_color: string;
  secondary_color: string;
  background_color: string;
  allowed_domains: string[];
  escalation_threshold: number;
  is_demo: boolean;
}

export interface ToolExecutionRecord {
  tool_name: string;
  arguments_masked: Record<string, unknown>;
  result_summary: string;
  requires_confirmation: boolean;
  confirmed: boolean;
  status: "pending_confirmation" | "executed" | "cancelled" | "error";
  latency_ms: number;
}

export interface PendingActionConfirmation {
  action_id: string;
  tool_name: "crear_reclamo" | "derivar_a_humano";
  summary: string;
  arguments: Record<string, unknown>;
}

export interface ChatResponsePayload {
  answer: string;
  intent: IntentType;
  mode: ResponseMode;
  provider?: string;
  model?: string;
  embedding_model?: string;
  sources: SourceCitation[];
  escalated: boolean;
  answered?: boolean;
  suggested_topic?: string | null;
  escalation_reason?: string | null;
  order_data?: OrderRecord | null;
  metrics_data?: LogisticsSummary | null;
  claim_data?: ClaimRecord | null;
  tool_executions?: ToolExecutionRecord[];
  pending_confirmation?: PendingActionConfirmation | null;
  latency_ms?: number;
}

export interface StoredMessage {
  id: number | string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  intent: IntentType | null;
  sources: SourceCitation[];
  tool_calls?: ToolExecutionRecord[];
  escalated: boolean;
  model_used?: string | null;
  latency_ms?: number | null;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  session_id: string;
  channel: string;
  status: string;
  escalated: boolean;
  escalation_reason: string | null;
  message_count: number;
  last_message: string;
  updated_at: string;
}

export interface QueryTraceRecord {
  id: number;
  question: string;
  intent: string;
  chunk_ids: number[];
  sources_snapshot: Array<{
    document_slug: string;
    document_title: string;
    section_title: string;
    page_number: number;
    score: number;
  }>;
  top_score: number;
  model: string;
  provider: string;
  mode: string;
  latency_ms: number;
  answered: boolean;
  escalated: boolean;
  suggested_topic: string | null;
  created_at: string;
}

export interface UnansweredGroup {
  topic: string;
  count: number;
  suggested_document: string;
  sample_questions: string[];
  last_asked_at: string;
}

export interface DocumentVersionSummary {
  id: string | number;
  version_number: number;
  status: "indexando" | "vigente" | "archivada" | "error";
  title: string;
  filename: string;
  page_count: number;
  effective_date: string | null;
  created_at?: string | null;
}

export interface DocumentSummary {
  id: string | number;
  slug: string;
  title: string;
  category: string;
  is_demo: boolean;
  status: "indexando" | "listo" | "error" | "archivado";
  page_count: number;
  filename: string;
  version_number?: number;
  effective_date?: string | null;
  storage_backend?: string;
  updated_at?: string | null;
  archived_at?: string | null;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
  versions?: DocumentVersionSummary[];
}

export interface AiHealthResponse {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  mode: ResponseMode;
  llm_provider?: string;
  llm_model?: string;
  embedding_provider?: string;
  embedding_model?: string;
  storage_backend?: string;
  documents_indexed: number;
  detail?: string | null;
}
