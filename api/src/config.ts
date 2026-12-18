export interface ApiConfig {
  port: number;
  host: string;
  databaseUrl: string;
  aiServiceUrl: string;
  maxMessageLength: number;
  rateLimitMax: number;
}

export function loadConfig(): ApiConfig {
  return {
    port: Number(process.env.API_PORT ?? 3001),
    host: process.env.API_HOST ?? "0.0.0.0",
    databaseUrl:
      process.env.DATABASE_URL ??
      "postgresql://lynx_user:lynx_demo_password@localhost:5432/lynx_db",
    aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:8000",
    maxMessageLength: Number(process.env.MAX_MESSAGE_LENGTH ?? 600),
    rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 60),
  };
}
