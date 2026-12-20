# Registro de Progreso — Lynx

## Principios

- Proyecto de portafolio con información, pedidos e indicadores ficticios; no usar marcas ni políticas reales.
- El asistente solo responde con fragmentos recuperados o resultados de herramientas; si falta respaldo, lo indica y escala.
- Interfaz y mensajes en español. No guardar claves en Git; usar `.env` ignorado y `.env.example`.

## Estado al 2026-12-17

- [x] MVP base: chat, agentes, RAG local, pedidos, logística, documentos semilla, API, frontend y Compose.
- [x] Fase 1: renderizado Markdown sanitizado en el chat y visor.
- [ ] Fase 2: gestión completa de documentos PDF y RAG; se añadieron rutas versionadas, indexación por página, citas, trazabilidad y controles de documentos. Falta prueba integrada con PostgreSQL y Compose.
- [ ] Fase 3: detalle ampliado de pedidos, lista de 10–12 pedidos y timeline.
- [ ] Fase 4: incidencias editables y métricas/pronóstico calculados desde los datos.
- [ ] Fase 5: 15 preguntas de evaluación, cobertura de pruebas y documentación final.

## Componentes

- `frontend/`: Next.js 15, React 19, TypeScript y Tailwind.
- `api/`: Fastify, TypeScript, Zod y PostgreSQL.
- `ai-service/`: FastAPI/Python, agentes de políticas, pedidos y logística.
- `db/`: PostgreSQL 16 + pgvector.
- `data/documents/`: cuatro documentos ficticios Markdown; `data/seeds/`: pedidos y métricas ficticios.
- El RAG usa embeddings deterministas de 384 dimensiones y recuperación híbrida. Proveedores LLM opcionales: Gemini, OpenAI y Ollama; modo demo disponible.
- La carga PDF valida tipo, tamaño y firma, extrae texto por página, fragmenta y guarda embeddings. El procesamiento es síncrono; estado de progreso asíncrono pendiente.

## Verificación de este ciclo

- Pytest: 7/7 pasaron.
- API: `npm run build` pasó; Vitest 5/5 pasaron.
- Frontend: `npm run build` pasó.
- Docker Compose no inició: error de conexión al pipe `dockerDesktopLinuxEngine`; queda pendiente verificación de runtime y flujo de PDF.
- No se hicieron commits porque el ciclo Compose exigido por fase no pudo verificarse.

## Pendiente

1. Iniciar/verificar Docker Desktop y probar carga, reemplazo, eliminación, persistencia e indexación de PDF contra PostgreSQL.
2. Completar Fases 3–5 del encargo y añadir sus pruebas.
3. Revisar actualización de Next.js y alertas de dependencias.
