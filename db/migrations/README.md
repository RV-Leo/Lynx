# Migraciones SQL versionadas (Supabase / PostgreSQL + pgvector)

Ejecuta estos archivos en orden en el **SQL Editor** de Supabase (o automáticamente vía Docker Compose):

1. `001_multitenant_schema.sql`: Crea el esquema multi-negocio completo con `tenant_id` en todas las tablas y `pgvector` HNSW.
2. `002_rls_policies.sql`: Activa Row Level Security y políticas por `tenant_id` y rol (`admin` / `agent`).
3. `003_storage_buckets.sql`: Configura el bucket privado `lynx-documents` en Supabase Storage (se omite sin error en Postgres local sin esquema `storage`).
4. `004_seed_demo.sql`: Inserta el negocio ficticio **Brava Tech & Hogar**, usuarios demo y los 8 productos del catálogo.

Para indexar los documentos base, 12 pedidos, 6 incidencias y 4 reclamos/tickets:
```bash
cd ai-service
python -m scripts.seed_and_index
```
