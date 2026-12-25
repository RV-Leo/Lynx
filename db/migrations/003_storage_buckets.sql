-- =============================================================================
-- Lynx - Migración 003: Bucket privado en Supabase Storage para PDFs
-- Se ejecuta de forma segura: si el esquema `storage` no existe (Postgres local),
-- no produce error y deja el flujo listo para fallback local en UPLOADS_DIR.
-- =============================================================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'lynx-documents',
            'lynx-documents',
            FALSE,
            10485760,
            ARRAY['application/pdf']
        )
        ON CONFLICT (id) DO UPDATE SET
            public = FALSE,
            file_size_limit = 10485760,
            allowed_mime_types = ARRAY['application/pdf'];

        -- Políticas por prefijo de carpeta: <tenant_id>/<document_id>/<archivo.pdf>
        EXECUTE 'DROP POLICY IF EXISTS lynx_docs_read_tenant ON storage.objects';
        EXECUTE $pol$
            CREATE POLICY lynx_docs_read_tenant ON storage.objects
            FOR SELECT
            USING (
                bucket_id = 'lynx-documents'
                AND app.has_tenant_access((split_part(name, '/', 1))::uuid)
            )
        $pol$;

        EXECUTE 'DROP POLICY IF EXISTS lynx_docs_write_admin ON storage.objects';
        EXECUTE $pol$
            CREATE POLICY lynx_docs_write_admin ON storage.objects
            FOR ALL
            USING (
                bucket_id = 'lynx-documents'
                AND app.has_tenant_role((split_part(name, '/', 1))::uuid, ARRAY['admin'])
            )
            WITH CHECK (
                bucket_id = 'lynx-documents'
                AND app.has_tenant_role((split_part(name, '/', 1))::uuid, ARRAY['admin'])
            )
        $pol$;
    END IF;
END $$;
