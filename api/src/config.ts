export interface ApiConfig {
  port: number;
  host: string;
  databaseUrl: string;
  aiServiceUrl: string;
  defaultTenantId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  adminAuthMode: "supabase" | "demo";
  maxMessageLength: number;
  rateLimitMax: number;
  widgetRateLimitMax: number;
}

export function loadConfig(): ApiConfig {
  const supabaseUrl = (process.env.SUPABASE_URL ?? "").trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY ?? "").trim();
  const requestedAuthMode = (process.env.ADMIN_AUTH_MODE ?? "demo").trim().toLowerCase();
  const adminAuthMode = requestedAuthMode === "supabase" && supabaseUrl && supabaseAnonKey ? "supabase" : "demo";

  return {
    port: Number(process.env.API_PORT ?? 3001),
    host: process.env.API_HOST ?? "0.0.0.0",
    databaseUrl:
      process.env.DATABASE_URL ??
      "postgresql://lynx_user:lynx_demo_password@localhost:5432/lynx_db",
    aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:8000",
    defaultTenantId:
      process.env.DEFAULT_TENANT_ID ?? "00000000-0000-4000-8000-000000000001",
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim(),
    adminAuthMode,
    maxMessageLength: Number(process.env.MAX_MESSAGE_LENGTH ?? 600),
    rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 60),
    widgetRateLimitMax: Number(process.env.WIDGET_RATE_LIMIT_MAX ?? 25),
  };
}
