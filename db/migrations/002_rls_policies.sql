-- =============================================================================
-- Lynx - Migración 002: Row Level Security (RLS) multi-negocio y por rol
-- Garantiza que un negocio jamás pueda leer ni modificar datos de otro.
-- Compatible con JWT de Supabase (request.jwt.claims.sub) y app.current_user_id.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    claims_text TEXT;
    sub_text TEXT;
    local_uid TEXT;
BEGIN
    -- 1. Variable de sesión local (pruebas PostgreSQL o middleware SQL)
    local_uid := NULLIF(current_setting('app.current_user_id', true), '');
    IF local_uid IS NOT NULL THEN
        RETURN local_uid::uuid;
    END IF;

    -- 2. Claim 'sub' de JWT de Supabase PostgREST
    claims_text := NULLIF(current_setting('request.jwt.claims', true), '');
    IF claims_text IS NOT NULL THEN
        sub_text := NULLIF(claims_text::jsonb ->> 'sub', '');
        IF sub_text IS NOT NULL THEN
            RETURN sub_text::uuid;
        END IF;
    END IF;

    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app.has_tenant_access(target_tenant UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.tenant_users tu
        WHERE tu.tenant_id = target_tenant
          AND tu.user_id = app.current_user_id()
          AND tu.active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION app.has_tenant_role(target_tenant UUID, allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.tenant_users tu
        WHERE tu.tenant_id = target_tenant
          AND tu.user_id = app.current_user_id()
          AND tu.active = TRUE
          AND tu.role = ANY (allowed_roles)
    );
$$;

-- Activar RLS en TODAS las tablas
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE query_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tool_execution_logs ENABLE ROW LEVEL SECURITY;

-- tenants
DROP POLICY IF EXISTS tenants_select_member ON tenants;
CREATE POLICY tenants_select_member ON tenants
    FOR SELECT USING (app.has_tenant_access(id));

DROP POLICY IF EXISTS tenants_update_admin ON tenants;
CREATE POLICY tenants_update_admin ON tenants
    FOR UPDATE USING (app.has_tenant_role(id, ARRAY['admin']))
    WITH CHECK (app.has_tenant_role(id, ARRAY['admin']));

-- tenant_users
DROP POLICY IF EXISTS tenant_users_select_member ON tenant_users;
CREATE POLICY tenant_users_select_member ON tenant_users
    FOR SELECT USING (app.has_tenant_access(tenant_id));

DROP POLICY IF EXISTS tenant_users_manage_admin ON tenant_users;
CREATE POLICY tenant_users_manage_admin ON tenant_users
    FOR ALL USING (app.has_tenant_role(tenant_id, ARRAY['admin']))
    WITH CHECK (app.has_tenant_role(tenant_id, ARRAY['admin']));

-- documents / document_versions / chunks (lectura admin+agent; escritura solo admin)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['documents', 'document_versions', 'chunks', 'products'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_select_member ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_select_member ON %I FOR SELECT USING (app.has_tenant_access(tenant_id))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_write_admin ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_write_admin ON %I FOR ALL USING (app.has_tenant_role(tenant_id, ARRAY[''admin''])) WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'']))',
            tbl, tbl
        );
    END LOOP;
END $$;

-- orders / order_items / incidents (admin y agent pueden leer y actualizar; borrar solo admin)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['orders', 'order_items', 'incidents'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_select_member ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_select_member ON %I FOR SELECT USING (app.has_tenant_access(tenant_id))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_insert_staff ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_insert_staff ON %I FOR INSERT WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent'']))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_update_staff ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_update_staff ON %I FOR UPDATE USING (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent''])) WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent'']))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_delete_admin ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_delete_admin ON %I FOR DELETE USING (app.has_tenant_role(tenant_id, ARRAY[''admin'']))',
            tbl, tbl
        );
    END LOOP;
END $$;

-- claims / conversations / messages (admin y agent gestionan; borrar solo admin)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['claims', 'conversations', 'messages'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_select_member ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_select_member ON %I FOR SELECT USING (app.has_tenant_access(tenant_id))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_insert_staff ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_insert_staff ON %I FOR INSERT WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent'']))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_update_staff ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_update_staff ON %I FOR UPDATE USING (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent''])) WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent'']))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_delete_admin ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_delete_admin ON %I FOR DELETE USING (app.has_tenant_role(tenant_id, ARRAY[''admin'']))',
            tbl, tbl
        );
    END LOOP;
END $$;

-- query_logs / tool_execution_logs (lectura/inserción staff; borrado solo admin)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['query_logs', 'tool_execution_logs'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_select_member ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_select_member ON %I FOR SELECT USING (app.has_tenant_access(tenant_id))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_insert_staff ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_insert_staff ON %I FOR INSERT WITH CHECK (app.has_tenant_role(tenant_id, ARRAY[''admin'', ''agent'']))',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_delete_admin ON %I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_delete_admin ON %I FOR DELETE USING (app.has_tenant_role(tenant_id, ARRAY[''admin'']))',
            tbl, tbl
        );
    END LOOP;
END $$;
