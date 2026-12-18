export type IntentType = "policies" | "orders" | "logistics";
export type ResponseMode = "demo" | "llm";

export interface SourceCitation {
  document_slug: string;
  document_title: string;
  section_title: string;
  score: number;
  excerpt: string;
}

export interface OrderItem {
  sku: string;
  name: string;
  qty: number;
  price_pen: number;
}

export interface OrderRecord {
  code: string;
  customer_alias: string;
  status: string;
  district: string;
  items: OrderItem[];
  total_pen: number;
  estimated_delivery: string | null;
  last_update: string | null;
  tracking_note: string;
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
  id: number;
  order_code: string | null;
  category: string;
  severity: string;
  status: string;
  summary: string;
  reported_at: string | null;
}

export interface LogisticsSummary {
  latest_metric: LogisticsMetricRecord | null;
  recent_incidents: LogisticsIncidentRecord[];
}

export interface ChatResponsePayload {
  answer: string;
  intent: IntentType;
  mode: ResponseMode;
  sources: SourceCitation[];
  escalated: boolean;
  escalation_reason?: string | null;
  order_data?: OrderRecord | null;
  metrics_data?: LogisticsSummary | null;
}

export interface StoredMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  intent: IntentType | null;
  sources: SourceCitation[];
  escalated: boolean;
  created_at: string;
}

export interface DocumentSummary {
  slug: string;
  title: string;
  category: string;
  is_demo: boolean;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
}

export interface AiHealthResponse {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  mode: ResponseMode;
  documents_indexed: number;
  detail?: string | null;
}
