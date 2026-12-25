-- =============================================================================
-- Lynx - Migración 001: Esquema multi-negocio (multi-tenant) + pgvector
-- Compatible con Supabase (PostgreSQL 15/16) y PostgreSQL local con pgvector.
-- Todos los datos de negocio llevan tenant_id para aislamiento estricto.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Esquema utilitario para helpers de RLS compatibles con Supabase Auth y sesiones SQL locales
CREATE SCHEMA IF NOT EXISTS app;

-- Negocios / tenants
CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(120) UNIQUE NOT NULL,
    name VARCHAR(160) NOT NULL,
    industry VARCHAR(120) NOT NULL DEFAULT '',
    public_key VARCHAR(120) UNIQUE NOT NULL,
    assistant_name VARCHAR(80) NOT NULL DEFAULT 'Lynx',
    assistant_tone VARCHAR(80) NOT NULL DEFAULT 'cercano y claro',
    welcome_message TEXT NOT NULL DEFAULT '¡Hola! Soy el asistente virtual. ¿En qué te ayudo hoy?',
    primary_color VARCHAR(16) NOT NULL DEFAULT '#0F766E',
    secondary_color VARCHAR(16) NOT NULL DEFAULT '#F59E0B',
    background_color VARCHAR(16) NOT NULL DEFAULT '#F8FAFC',
    allowed_domains TEXT[] NOT NULL DEFAULT ARRAY['http://localhost:3000', 'http://127.0.0.1:3000'],
    escalation_threshold NUMERIC(4, 3) NOT NULL DEFAULT 0.300 CHECK (escalation_threshold >= 0 AND escalation_threshold <= 1),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Usuarios vinculados a cada negocio con rol (admin o agent)
CREATE TABLE IF NOT EXISTS tenant_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(160) NOT NULL DEFAULT '',
    role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'agent')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, user_id),
    UNIQUE (tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_tenant_users_user_id ON tenant_users (user_id);
CREATE INDEX IF NOT EXISTS idx_tenant_users_tenant_role ON tenant_users (tenant_id, role);

-- Documentos lógicos de políticas y procedimientos
CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    slug VARCHAR(120) NOT NULL,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'general',
    status VARCHAR(20) NOT NULL DEFAULT 'indexando'
        CHECK (status IN ('indexando', 'listo', 'error', 'archivado')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    current_version_id UUID,
    effective_date DATE,
    page_count INTEGER NOT NULL DEFAULT 1,
    filename VARCHAR(255) NOT NULL DEFAULT '',
    storage_path TEXT,
    error_message TEXT,
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_documents_tenant_status ON documents (tenant_id, status);

-- Versiones históricas de cada documento (al reemplazar, la anterior queda archivada)
CREATE TABLE IF NOT EXISTS document_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'indexando'
        CHECK (status IN ('indexando', 'vigente', 'archivada', 'error')),
    title VARCHAR(255) NOT NULL,
    filename VARCHAR(255) NOT NULL DEFAULT '',
    storage_path TEXT,
    content_markdown TEXT NOT NULL DEFAULT '',
    pages JSONB NOT NULL DEFAULT '[]'::jsonb,
    page_count INTEGER NOT NULL DEFAULT 1,
    effective_date DATE,
    error_message TEXT,
    uploaded_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_document_versions_doc ON document_versions (tenant_id, document_id, version_number DESC);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_documents_current_version'
    ) THEN
        ALTER TABLE documents
            ADD CONSTRAINT fk_documents_current_version
            FOREIGN KEY (current_version_id) REFERENCES document_versions(id) ON DELETE SET NULL;
    END IF;
END $$;

-- Fragmentos indexados con embedding vectorial (384 dims) y trazabilidad de página
CREATE TABLE IF NOT EXISTS chunks (
    id BIGSERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    document_version_id UUID NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
    section_title VARCHAR(255) NOT NULL,
    chunk_index INTEGER NOT NULL,
    page_number INTEGER NOT NULL DEFAULT 1,
    content TEXT NOT NULL,
    token_count INTEGER NOT NULL DEFAULT 0,
    embedding vector(384) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_version_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
    ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_chunks_tenant_active
    ON chunks (tenant_id, is_active, document_id);

-- Productos ficticios para la tienda de demostración
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sku VARCHAR(40) NOT NULL,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
    badge VARCHAR(60),
    accent_color VARCHAR(16) NOT NULL DEFAULT '#0F766E',
    stock INTEGER NOT NULL DEFAULT 0,
    warranty_label VARCHAR(80) NOT NULL DEFAULT '12 meses',
    return_window_days INTEGER NOT NULL DEFAULT 10,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, sku)
);

-- Pedidos
CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code VARCHAR(32) NOT NULL,
    customer_alias VARCHAR(120) NOT NULL,
    customer_email_masked VARCHAR(160) NOT NULL DEFAULT '',
    customer_phone_masked VARCHAR(60) NOT NULL DEFAULT '',
    status VARCHAR(40) NOT NULL CHECK (
        status IN (
            'recibido',
            'en_preparacion',
            'despachado',
            'listo_para_retiro',
            'en_ruta',
            'entregado',
            'retrasado',
            'incidencia_reportada',
            'cancelado'
        )
    ),
    district VARCHAR(100) NOT NULL,
    address_masked VARCHAR(200) NOT NULL DEFAULT '',
    total_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
    estimated_delivery DATE,
    last_update TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    tracking_note TEXT NOT NULL DEFAULT '',
    timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_status ON orders (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_tenant_district ON orders (tenant_id, district);

-- Artículos por pedido (normalizados)
CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sku VARCHAR(40) NOT NULL,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'general',
    qty INTEGER NOT NULL CHECK (qty > 0),
    unit_price_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
    subtotal_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (tenant_id, order_id);

-- Incidencias logísticas
CREATE TABLE IF NOT EXISTS incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    order_code VARCHAR(32),
    category VARCHAR(80) NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('baja', 'media', 'alta')),
    status VARCHAR(30) NOT NULL CHECK (status IN ('abierta', 'en_revision', 'resuelta')),
    summary TEXT NOT NULL,
    suggested_action TEXT NOT NULL DEFAULT '',
    reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incidents_tenant_status ON incidents (tenant_id, status, severity);

-- Conversaciones (admin y widget)
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    session_id VARCHAR(120) NOT NULL,
    channel VARCHAR(20) NOT NULL DEFAULT 'admin' CHECK (channel IN ('admin', 'widget', 'api')),
    origin_domain VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'activa' CHECK (status IN ('activa', 'derivada', 'cerrada')),
    escalated BOOLEAN NOT NULL DEFAULT FALSE,
    escalation_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, session_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_updated ON conversations (tenant_id, updated_at DESC);

-- Mensajes
CREATE TABLE IF NOT EXISTS messages (
    id BIGSERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
    content TEXT NOT NULL,
    intent VARCHAR(40),
    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
    tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
    escalated BOOLEAN NOT NULL DEFAULT FALSE,
    model_used VARCHAR(120),
    latency_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (tenant_id, conversation_id, created_at, id);

-- Reclamos y tickets derivados a humano
CREATE TABLE IF NOT EXISTS claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tracking_code VARCHAR(40) NOT NULL,
    record_type VARCHAR(30) NOT NULL DEFAULT 'reclamo'
        CHECK (record_type IN ('reclamo', 'ticket_derivado')),
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    order_code VARCHAR(32),
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    claim_type VARCHAR(80) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'abierto'
        CHECK (status IN ('abierto', 'en_revision', 'resuelto', 'cerrado')),
    priority VARCHAR(20) NOT NULL DEFAULT 'media'
        CHECK (priority IN ('baja', 'media', 'alta')),
    description TEXT NOT NULL,
    conversation_summary TEXT NOT NULL DEFAULT '',
    customer_contact_masked VARCHAR(160) NOT NULL DEFAULT '',
    assigned_to UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    UNIQUE (tenant_id, tracking_code)
);

CREATE INDEX IF NOT EXISTS idx_claims_tenant_status ON claims (tenant_id, status, created_at DESC);

-- Trazabilidad de consultas RAG/Agente y preguntas sin respuesta
CREATE TABLE IF NOT EXISTS query_logs (
    id BIGSERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    message_id BIGINT REFERENCES messages(id) ON DELETE SET NULL,
    question TEXT NOT NULL,
    intent VARCHAR(40) NOT NULL DEFAULT 'policies',
    chunk_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    sources_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    top_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
    tool_executions JSONB NOT NULL DEFAULT '[]'::jsonb,
    answer_preview TEXT NOT NULL DEFAULT '',
    model VARCHAR(120) NOT NULL DEFAULT 'demo',
    provider VARCHAR(40) NOT NULL DEFAULT 'demo',
    mode VARCHAR(20) NOT NULL DEFAULT 'demo' CHECK (mode IN ('demo', 'llm')),
    latency_ms INTEGER NOT NULL DEFAULT 0,
    answered BOOLEAN NOT NULL DEFAULT TRUE,
    escalated BOOLEAN NOT NULL DEFAULT FALSE,
    suggested_topic VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_query_logs_tenant_created ON query_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_query_logs_unanswered ON query_logs (tenant_id, answered, created_at DESC);

-- Registro auditable de ejecuciones de herramientas del agente (con PII enmascarada)
CREATE TABLE IF NOT EXISTS tool_execution_logs (
    id BIGSERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    tool_name VARCHAR(80) NOT NULL,
    arguments_masked JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_summary TEXT NOT NULL DEFAULT '',
    requires_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
    confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(30) NOT NULL DEFAULT 'executed'
        CHECK (status IN ('pending_confirmation', 'executed', 'cancelled', 'error')),
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tool_logs_tenant_created ON tool_execution_logs (tenant_id, created_at DESC);

-- Trigger utilitario para updated_at
CREATE OR REPLACE FUNCTION app.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenants', 'tenant_users', 'documents', 'incidents', 'conversations', 'claims'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()',
            tbl, tbl
        );
    END LOOP;
END $$;
