export type IntentType = "policies" | "orders" | "logistics";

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
  severity: "baja" | "media" | "alta" | string;
  status: string;
  summary: string;
  reported_at: string | null;
}

export interface LogisticsSummary {
  latest_metric: LogisticsMetricRecord | null;
  recent_incidents: LogisticsIncidentRecord[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  intent?: IntentType;
  sources?: SourceCitation[];
  escalated?: boolean;
  escalationReason?: string | null;
  orderData?: OrderRecord | null;
  metricsData?: LogisticsSummary | null;
  timestamp: string;
}

export interface DocumentSummary {
  id: number;
  slug: string;
  title: string;
  category: string;
  is_demo: boolean;
  status: "indexando" | "listo" | "error";
  page_count: number;
  filename: string;
  updated_at?: string | null;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
}

export interface SystemHealth {
  status: "ok" | "degraded";
  mode?: "demo" | "llm";
}
