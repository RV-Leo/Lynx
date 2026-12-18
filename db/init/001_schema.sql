-- =============================================================================
-- Lynx - Esquema inicial de PostgreSQL + pgvector
-- Proyecto de demostración con datos ficticios (no oficial)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- Documentos de políticas y procedimientos de demostración
CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(120) UNIQUE NOT NULL,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(80) NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT TRUE,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Fragmentos indexados con embedding vectorial (384 dimensiones)
CREATE TABLE IF NOT EXISTS document_chunks (
    id SERIAL PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    section_title VARCHAR(255) NOT NULL,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector(384) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, chunk_index)
);

-- Índice HNSW para búsqueda vectorial eficiente incluso con pocos registros
CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding
    ON document_chunks USING hnsw (embedding vector_cosine_ops);

-- Pedidos ficticios de demostración
CREATE TABLE IF NOT EXISTS orders (
    code VARCHAR(32) PRIMARY KEY,
    customer_alias VARCHAR(120) NOT NULL,
    status VARCHAR(40) NOT NULL CHECK (
        status IN (
            'en_preparacion',
            'listo_para_retiro',
            'en_ruta',
            'entregado',
            'retrasado',
            'incidencia_reportada',
            'cancelado'
        )
    ),
    district VARCHAR(100) NOT NULL,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
    estimated_delivery DATE,
    last_update TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    tracking_note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indicadores logísticos diarios de demostración
CREATE TABLE IF NOT EXISTS logistics_metrics (
    id SERIAL PRIMARY KEY,
    metric_date DATE UNIQUE NOT NULL,
    pending_orders INTEGER NOT NULL DEFAULT 0,
    in_transit_orders INTEGER NOT NULL DEFAULT 0,
    delayed_orders INTEGER NOT NULL DEFAULT 0,
    delivered_today INTEGER NOT NULL DEFAULT 0,
    open_incidents INTEGER NOT NULL DEFAULT 0,
    on_time_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Incidencias logísticas de demostración
CREATE TABLE IF NOT EXISTS logistics_incidents (
    id SERIAL PRIMARY KEY,
    order_code VARCHAR(32) REFERENCES orders(code) ON DELETE SET NULL,
    category VARCHAR(80) NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('baja', 'media', 'alta')),
    status VARCHAR(30) NOT NULL CHECK (status IN ('abierta', 'en_revision', 'resuelta')),
    summary TEXT NOT NULL,
    reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sesiones de conversación
CREATE TABLE IF NOT EXISTS conversations (
    id SERIAL PRIMARY KEY,
    session_id VARCHAR(100) UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mensajes del chat y trazabilidad de fuentes
CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    intent VARCHAR(40),
    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
    escalated BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id
    ON messages(conversation_id, created_at);
