# Registro de Progreso — Lynx (`progress.md`)

Este documento resume el estado actual del proyecto **Lynx** para que cualquier otro agente, IDE o desarrollador pueda retomar el trabajo con contexto completo.

---

## 1. Reglas y principios del proyecto

- **Independencia total:** proyecto de portafolio 100 % ficticio inspirado en operaciones de tienda por departamentos peruana. **Prohibido** usar marcas, logotipos, políticas internas o datos reales de comercios reales.
- **Sin alucinaciones:** el asistente solo responde con fragmentos recuperados de documentos de demostración o resultados de herramientas tipadas en PostgreSQL. Si falta respaldo o un pedido no existe, debe informarlo y ofrecer escalamiento.
- **Idioma:** toda la interfaz, mensajes de error y respuestas deben mantenerse en español.
- **Sin secretos en el repositorio:** las claves van exclusivamente en `.env` (ignorado por `.gitignore`), usando `.env.example` como plantilla.

---

## 2. Estado actual (MVP completado y operativo)

Todas las etapas del MVP están implementadas, probadas y ejecutándose en **Docker Compose**:

- [x] **Etapa 1 — Base, esquema SQL y datos de demostración**
- [x] **Etapa 2 — Servicio de IA en Python (`ai-service`) + integración LLM real**
- [x] **Etapa 3 — API principal en Node.js (`api`)**
- [x] **Etapa 4 — Interfaz web en Next.js (`frontend`)**
- [x] **Etapa 5 — Docker Compose, documentación (`README.md`, `ENDPOINTS.md`) y verificación en vivo**

---

## 3. Estructura implementada

- `db/init/001_schema.sql`: esquema PostgreSQL + `pgvector` (`documents`, `document_chunks` con índice HNSW `vector(384)`, `orders`, `logistics_metrics`, `logistics_incidents`, `conversations`, `messages`).
- `data/documents/`: 4 documentos Markdown ficticios (`01_cambios_devoluciones_garantias.md`, `02_preguntas_frecuentes_entregas.md`, `03_reporte_producto_danado.md`, `04_procedimiento_recepcion_despacho.md`).
- `data/seeds/`: `orders.json` (6 pedidos `LYX-1001` a `LYX-1006`) y `logistics_metrics.json`.
- `data/eval/eval_questions.json`: 7 preguntas de evaluación (`eval-01` a `eval-07`) con fuentes esperadas y caso de escalamiento.
- `ai-service/`:
  - `app/main.py`: FastAPI (`/health`, `/chat`, `/orders/{code}`, `/metrics`, `/documents`, `/documents/{slug}`).
  - `app/embeddings.py` y `app/chunker.py`: chunking por secciones `## ` y embeddings deterministas locales de 384 dimensiones + similitud léxica en español.
  - `app/repository.py`: `PostgresRepository` (pgvector `<=>`) e `InMemoryRepository` (para pruebas sin BD), con `DatabaseUnavailableError` (`HTTP 503`).
  - `app/agents/`: `coordinator.py`, `policies_agent.py` (`RAG_MIN_SCORE=0.30`), `orders_agent.py`, `logistics_agent.py`.
  - `app/llm.py`: cliente real para `gemini`, `openai` y `ollama`, con respaldo automático a modo `demo` determinista si no hay proveedor configurado.
  - `scripts/seed_and_index.py`: inicializa esquema, indexa documentos y siembra pedidos/métricas de forma idempotente.
  - `tests/test_ai_service.py`: suite Pytest (6 pruebas).
- `api/`:
  - `src/app.ts`, `src/server.ts`, `src/config.ts`, `src/types.ts`, `src/db.ts`, `src/aiClient.ts`.
  - Validación con Zod, CORS, rate limiting (`60/min`), límite de mensaje (`600` caracteres), persistencia en PostgreSQL y manejo de errores `503`.
  - `tests/api.test.ts`: suite Vitest (5 pruebas).
- `frontend/`:
  - Next.js `15.1.4`, React `19.0.0`, Tailwind CSS `3.4.17`.
  - Tema oscuro estilo GitHub/Orca con isotipo en `public/lynx-logo.png`.
  - `src/app/page.tsx` + componentes `OrderTrackerCard.tsx`, `OrderStatusBadge.tsx`, `LogisticsPanel.tsx`, `DocumentModal.tsx`.
- `docker-compose.yml`, `.env.example`, `.env` (local), `README.md`, `docs/ENDPOINTS.md`.

---

## 4. Verificaciones y pruebas ejecutadas

1. **Pytest (`ai-service`):** `.\.venv\Scripts\python.exe -m pytest -v` → **6/6 pasaron** (`test_eval_questions_policies_and_escalation`, `test_order_lookup_valid_and_missing`, `test_logistics_metrics_endpoint_and_chat`, `test_documents_endpoints`, `test_database_unavailable_handling`, `test_real_llm_mode_with_gemini_mock`).
2. **Vitest + TypeScript (`api`):** `npm run build` (`tsc`) y `npm test` (`vitest run`) → **5/5 pasaron**.
3. **Next.js (`frontend`):** `npm run build` → compilado sin errores.
4. **Docker Compose en vivo:** `docker compose up --build -d` levantó los 4 contenedores (`lynx-postgres` healthy, `lynx-ai-service`, `lynx-api`, `lynx-frontend`).
   - `http://localhost:3001/health` devolvió `status: "ok"`, `database: "connected"`, `aiService: "connected"`, `documentsIndexed: 16`.
   - `http://localhost:3000` devolvió HTTP `200`.

---

## 5. Siguientes pasos recomendados para continuar

1. **Inicializar Git y primer commit** (si el directorio aún no es un repositorio Git):
   ```powershell
   git init
   git add .
   git commit -m "feat: MVP completo de Lynx con RAG, Fastify, Next.js y Docker Compose"
   ```
2. **Configurar un modelo LLM real en `.env`:** elegir `LLM_PROVIDER=gemini` (con `LLM_API_KEY` de AI Studio), `openai`, u `ollama` local, y reiniciar `ai-service` (`docker compose up -d ai-service`).
3. **Pruebas E2E con navegador (Playwright):** validar el flujo completo desde `http://localhost:3000` (chat, citas, modal de documento, consulta de pedido y escalamiento).
4. **Control de sesión por usuario en pedidos:** asociar pedidos a un identificador de cliente autenticado si se evoluciona más allá del MVP.
5. **Actualizar Next.js:** considerar actualizar `next@15.1.4` a la versión parcheada recomendada por `npm` para mitigar el aviso de seguridad reportado durante la instalación.
