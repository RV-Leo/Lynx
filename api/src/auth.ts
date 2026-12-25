import type { FastifyReply, FastifyRequest } from "fastify";
import type { ApiConfig } from "./config.js";
import type { ConversationStore } from "./db.js";
import type { AuthenticatedUser, UserRole } from "./types.js";

const DEMO_USERS: Record<string, AuthenticatedUser> = {
  "demo-admin-token": {
    userId: "00000000-0000-4000-9000-000000000001",
    email: "admin@brava-demo.local",
    fullName: "Luciana Torres (Admin Demo)",
    tenantId: "00000000-0000-4000-8000-000000000001",
    role: "admin",
    authMode: "demo",
  },
  "demo-agent-token": {
    userId: "00000000-0000-4000-9000-000000000002",
    email: "agente@brava-demo.local",
    fullName: "Marcos Vega (Agente Demo)",
    tenantId: "00000000-0000-4000-8000-000000000001",
    role: "agent",
    authMode: "demo",
  },
};

export function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function resolveAuthUser(
  request: FastifyRequest,
  config: ApiConfig,
  store: ConversationStore
): Promise<AuthenticatedUser | null> {
  const token = extractBearerToken(request);

  if (config.adminAuthMode === "supabase") {
    if (!token) return null;
    try {
      const res = await fetch(`${config.supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: config.supabaseAnonKey,
        },
      });
      if (!res.ok) return null;
      const sbUser = (await res.json()) as { id?: string; email?: string };
      if (!sbUser.id) return null;
      const membership = await store.getUserMembership(sbUser.id);
      if (!membership) return null;
      return {
        userId: sbUser.id,
        email: sbUser.email ?? membership.email,
        fullName: membership.fullName || sbUser.email || "Usuario",
        tenantId: membership.tenantId,
        role: membership.role,
        authMode: "supabase",
      };
    } catch {
      return null;
    }
  }

  // Modo demostración (sin Supabase Auth configurado): respeta el rol elegido explícitamente
  if (token && DEMO_USERS[token]) {
    return { ...DEMO_USERS[token], tenantId: config.defaultTenantId };
  }
  const roleHeader = String(request.headers["x-demo-role"] ?? "").toLowerCase();
  if (roleHeader === "agent") {
    return { ...DEMO_USERS["demo-agent-token"], tenantId: config.defaultTenantId };
  }
  return { ...DEMO_USERS["demo-admin-token"], tenantId: config.defaultTenantId };
}

export function requireAuth(
  config: ApiConfig,
  store: ConversationStore,
  allowedRoles?: UserRole[]
) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveAuthUser(request, config, store);
    if (!user) {
      return reply.status(401).send({
        error: "unauthorized",
        message: "Debes iniciar sesión para acceder al panel de administración.",
      });
    }
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      return reply.status(403).send({
        error: "forbidden",
        message: "No tienes permisos suficientes para realizar esta acción.",
      });
    }
    (request as FastifyRequest & { authUser?: AuthenticatedUser }).authUser = user;
  };
}

export function getRequestUser(request: FastifyRequest, fallbackTenantId: string): AuthenticatedUser {
  const existing = (request as FastifyRequest & { authUser?: AuthenticatedUser }).authUser;
  if (existing) return existing;
  return {
    userId: "00000000-0000-4000-9000-000000000001",
    email: "admin@brava-demo.local",
    fullName: "Admin Demo",
    tenantId: fallbackTenantId,
    role: "admin",
    authMode: "demo",
  };
}

export function isAllowedWidgetOrigin(origin: string | undefined, allowedDomains: string[]): boolean {
  if (!origin) return true; // Solicitudes directas / servidor a servidor / curl de prueba
  if (!allowedDomains.length) return true;
  const normalized = origin.trim().replace(/\/+$/, "").toLowerCase();
  return allowedDomains.some((domain) => {
    const d = domain.trim().replace(/\/+$/, "").toLowerCase();
    return d === "*" || normalized === d;
  });
}

export function maskPiiText(text: string): string {
  return text
    .replace(/\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "$1***@$2")
    .replace(/(?<!\d)(\+?\d{1,3}[\s-]?)?(\d{2,3})[\s-]?(\d{3})[\s-]?(\d{2,4})(?!\d)/g, (_m, p1, _p2, _p3, p4) => {
      return `${p1 ? "+** " : ""}*** *** ${String(p4).slice(-2)}`;
    });
}
