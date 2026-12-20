-- Extensiones para documentos subidos, páginas y trazabilidad de consultas.
-- Idempotente: se puede ejecutar sobre una base ya creada con 001_schema.sql.

ALTER TABLE documents ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'listo';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS page_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS filename VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS storage_path TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS pages JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS page_number INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS query_traces (
    id SERIAL PRIMARY KEY,
    asked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    question TEXT NOT NULL,
    chunk_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    answer TEXT NOT NULL,
    model VARCHAR(120) NOT NULL,
    latency_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_query_traces_asked_at ON query_traces (asked_at DESC);
