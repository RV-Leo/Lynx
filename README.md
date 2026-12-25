# Lynx — Asistente Conversacional con RAG para Atención al Cliente y Logística

> **Aviso de demostración:** **Lynx** es un proyecto independiente de portafolio. Utiliza documentos, pedidos e indicadores **100 % ficticios** y no representa a ninguna tienda por departamentos ni constituye un canal oficial de atención.

---

## Arquitectura

```mermaid
flowchart LR
    User["Usuario (Web / Móvil)"] --> FE["Frontend\nNext.js 15 + React 19 + TypeScript"]
    FE -->|"HTTP / JSON"| API["API Principal\nNode.js + Fastify + Zod"]
    API -->|"Persistencia de sesiones"| DB[("PostgreSQL 16\n+ pgvector")]
    API -->|"POST /chat, /orders, /metrics"| AI["Servicio de IA\nPython 3.11 + FastAPI"]
    AI -->|"Coordinador"| POL["Políticas (RAG)"]
    AI -->|"Coordinador"| ORD["Pedidos (Tool tipada)"]
    AI -->|"Coordinador"| LOG["Logística (Métricas)"]
    POL --> DB
    ORD --> DB
    LOG --> DB
    POL -.->|"Opcional: Gemini / OpenAI / Ollama"| LLM["Proveedor LLM"]
```

## Esquema de base de datos multi-negocio (Supabase / PostgreSQL + pgvector)

Todas las tablas de datos incluyen `tenant_id` y **Row Level Security (RLS)** activo por negocio y por rol (`admin` / `agent`).

```mermaid
erDiagram
    tenants ||--o{ tenant_users : "tiene usuarios"
    tenants ||--o{ documents : "posee"
    tenants ||--o{ products : "catalogo"
    tenants ||--o{ orders : "recibe"
    tenants ||--o{ incidents : "registra"
    tenants ||--o{ claims : "gestiona"
    tenants ||--o{ conversations : "mantiene"
    tenants ||--o{ query_logs : "audita"
    tenants ||--o{ tool_execution_logs : "registra tools"

    documents ||--o{ document_versions : "versiona"
    document_versions ||--o{ chunks : "contiene"
    orders ||--o{ order_items : "incluye"
    orders ||--o{ incidents : "asocia"
    orders ||--o{ claims : "vincula"
    conversations ||--o{ messages : "contiene"
    conversations ||--o{ claims : "origina"
    conversations ||--o{ query_logs : "traza"
    conversations ||--o{ tool_execution_logs : "ejecuta"
```

---

## Stack y versiones utilizadas

- **Frontend:** Next.js `15.1.4`, React `19.0.0`, TypeScript `5.7.2`, Tailwind CSS `3.4.17`
- **API Principal:** Node.js `22` / `24`, Fastify `5.2.0`, Zod `3.24.1`, `pg` `8.13.1`
- **Servicio de IA:** Python `3.11`, FastAPI `0.115.6`, Pydantic `2.10.3`, `psycopg` `3.2.3`, `pgvector` `0.3.6`
- **Base de datos:** PostgreSQL `16` con extensión `pgvector` (índice HNSW de `384` dimensiones)
- **Orquestación local:** Docker Compose

---

## Requisitos y configuración

1. Copia el archivo de variables de entorno:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Elige cómo quieres que redacte las respuestas el servicio de IA editando `.env`:
   - **Google Gemini (recomendado, con tier gratuito en AI Studio):**
     ```env
     LLM_PROVIDER=gemini
     LLM_API_KEY=tu_clave_de_gemini
     LLM_MODEL=gemini-2.5-flash
     ```
   - **OpenAI:**
     ```env
     LLM_PROVIDER=openai
     LLM_API_KEY=tu_clave_de_openai
     LLM_MODEL=gpt-4o-mini
     ```
   - **Ollama (modelo local 100 % gratuito):**
     ```env
     LLM_PROVIDER=ollama
     OLLAMA_BASE_URL=http://host.docker.internal:11434
     LLM_MODEL=llama3.2
     ```
   - **Modo demostración determinista (sin clave ni modelo externo):**
     ```env
     LLM_PROVIDER=demo
     ```

---

## Cómo iniciar con Docker Compose

```powershell
docker compose up --build
```

Al iniciar:
1. PostgreSQL aplica automáticamente [`db/init/001_schema.sql`](db/init/001_schema.sql).
2. `ai-service` ejecuta `python -m scripts.seed_and_index` para indexar los documentos de `data/documents/` y sembrar pedidos e indicadores ficticios.
3. Accede a la aplicación web en: `http://localhost:3000`
4. API principal disponible en: `http://localhost:3001/health`

Para ejecutar manualmente la carga e indexación de datos dentro del contenedor:
```powershell
docker compose exec ai-service python -m scripts.seed_and_index
```

---

## Documentación de Endpoints

Consulta [docs/ENDPOINTS.md](docs/ENDPOINTS.md) para ver el detalle de contratos y ejemplos de uso.

---

## Ejecución de pruebas automatizadas

### 1. Servicio de IA (`ai-service` — Pytest)
Incluye evaluación de preguntas (`data/eval/eval_questions.json`), recuperación de fuentes, escalamiento sin respaldo, consulta de pedidos, métricas logísticas, integración LLM mockeada y manejo de caída de BD (`503`):
```powershell
cd ai-service
.\.venv\Scripts\python.exe -m pytest -v
```

### 2. API Principal (`api` — Vitest)
Incluye validación de entradas, coordinación de chat con historial, validación de códigos de pedido y manejo de errores `503` cuando la BD o el servicio de IA no están disponibles:
```powershell
cd api
npm run build
npm test
```

### 3. Frontend (`frontend` — Next.js)
```powershell
cd frontend
npm run build
```

---

## Limitaciones actuales y próximos pasos

- **Embeddings deterministas locales:** el vectorizador de 384 dimensiones funciona sin descargas ni GPU, pero puede reemplazarse fácilmente por un modelo denso multilingüe (`multilingual-e5-small` o `text-embedding-004`) para mejorar sinónimos complejos.
- **Autenticación de usuarios:** en el MVP los pedidos ficticios se consultan por código público (`LYX-1001` a `LYX-1006`). En producción se debe validar propiedad del pedido contra la sesión del cliente.
- **Escalamiento simulado:** los tickets `ESC-DEMO-XXXX` se registran en la conversación; el siguiente paso es integrarlos con un sistema real de mesa de ayuda o webhook.
- **Pruebas end-to-end con navegador:** agregar Playwright para validar el flujo completo desde el frontend contra Docker Compose.
