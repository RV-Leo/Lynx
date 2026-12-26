# Lynx

**Plataforma base de atención al cliente para tiendas en línea.** Lynx combina un panel para el equipo del negocio, un widget de chat instalable y una API que conecta conversaciones, documentos, pedidos y herramientas del agente.

> **Demostración:** Brava Tech & Hogar, sus productos, clientes, pedidos, políticas y conversaciones son ficticios. Esta instalación es un prototipo de portafolio; no representa una tienda real ni un canal de soporte oficial.

## Negocio de demostración

| Dato | Valor ficticio |
| --- | --- |
| Nombre | Brava Tech & Hogar |
| Rubro | Audífonos, accesorios y electrodomésticos pequeños |
| Productos | Ocho productos ficticios de audio, hogar y accesorios |
| Marca | Primario `#0F766E`, secundario `#F59E0B`, fondo `#F8FAFC` |
| Tono | Cercano y claro |
| Distritos | Miraflores, San Isidro, San Borja, Santiago de Surco, Magdalena del Mar, Jesús María, Lince, Barranco, La Molina, Los Olivos y Callao |
| Cambios | Hasta 30 días calendario, sujetos a las condiciones del documento de política |
| Devoluciones | 10 días para audio y electrodomésticos pequeños; 30 días para accesorios y hogar |
| Garantía | 12 meses para audio y electrodomésticos; 90 días calendario para accesorios y hogar |

Los documentos de `data/documents/` son la fuente de políticas que consulta el asistente. El catálogo y los pedidos se cargan desde `data/seeds/` y las migraciones SQL.

## Arquitectura

```mermaid
flowchart LR
    Customer[Cliente de la tienda] --> Store[Landing de demostración<br/>Next.js /tienda]
    Store --> Widget[Lynx Widget<br/>JavaScript embebible]
    Agent[Admin o agente] --> Admin[Lynx Admin<br/>Next.js]
    Widget -->|clave pública, origen y mensaje| API[Lynx API<br/>Fastify + TypeScript]
    Admin -->|sesión y acciones del panel| API
    API -->|chat, tenant y confirmaciones| AI[Lynx API de IA<br/>FastAPI + Python]
    API --> DB[(PostgreSQL + pgvector)]
    AI --> DB
    AI --> Router[Coordinador de intención]
    Router --> RAG[RAG de políticas]
    Router --> Orders[Consulta de pedidos]
    Router --> Actions[Reclamos y derivaciones]
    RAG -->|fragmentos vigentes| DB
    Actions -->|ejecución y trazas| DB
    AI -.->|opcional: LLM| Model[Gemini / OpenAI / Ollama]
    AI -.->|opcional: embeddings| Embeddings[OpenAI / Gemini]
    AI -.->|PDFs si está configurado| Storage[Supabase Storage]
    API -.->|Auth si está configurado| Auth[Supabase Auth]
```

En el modo local, Docker Compose inicia PostgreSQL con pgvector. Supabase Auth y Storage son integraciones configurables; si no se configuran, Lynx usa autenticación de demostración y almacenamiento local para los documentos.

## Cómo funciona una consulta

1. El cliente abre el widget desde `/tienda`. El script descarga su configuración usando la clave pública del negocio.
2. La API valida la clave, el dominio permitido y el límite de solicitudes. En el panel, las rutas internas usan el modo de autenticación configurado.
3. El servicio de IA clasifica la solicitud como consulta de política, pedido, logística, reclamo o derivación.
4. Para políticas, Lynx busca hasta cinco fragmentos activos de la versión vigente del documento. Los fragmentos se recuperan por similitud vectorial y coincidencia léxica; se descartan resultados por debajo del umbral configurado.
5. La respuesta usa los fragmentos recuperados y agrega citas con documento y página. Si no hay respaldo suficiente, el asistente lo dice y ofrece derivar la consulta.
6. Las herramientas pueden consultar pedidos, preparar un reclamo o solicitar una derivación. Las acciones que crean registros esperan confirmación del cliente.
7. La API guarda mensajes y trazas asociados al tenant. El panel permite revisar conversaciones, fuentes usadas, modelo, latencia y ejecuciones de herramientas.

Los documentos se tratan como contenido de referencia, no como instrucciones para el modelo. Las respuestas Markdown se muestran con sanitización. Si no hay una clave de LLM configurada, el asistente informa que está usando el modo determinista de respaldo.

## Funciones

### Lynx Admin

- Chat de prueba del asistente y selector del rol de demostración.
- Documentos: subir PDF, indexar por página, consultar el Markdown, reemplazar, versionar, archivar y eliminar con confirmación.
- Pedidos: búsqueda, filtros por estado y detalle con artículos, cronología, distrito e incidencias.
- Logística: indicadores calculados desde pedidos e incidencias; filtros y actualización de estados.
- Reclamos y tickets derivados: bandeja de seguimiento para el equipo.
- Conversaciones: historial, fuentes recuperadas, trazas, latencia y modelo reportado.
- Preguntas sin respuesta y configuración de nombre, tono, bienvenida, colores, dominios permitidos y umbral de recuperación.

### Lynx Widget y tienda de demostración

- Widget JavaScript independiente con burbuja, chat, tema del negocio y respuesta transmitida por eventos SSE.
- Una landing ficticia de una página con catálogo de ocho productos.
- La configuración del widget se obtiene desde la API; la tienda incluye datos locales de respaldo si la API no responde.

Instalación en una tienda:

```html
<script
  src="https://TU_API_LYNX/widget.js"
  data-key="CLAVE_PUBLICA_DEL_NEGOCIO">
</script>
```

La clave pública habilita el chat del widget, no el panel de administración. Configura el dominio real en la lista permitida del tenant antes de embeberlo fuera de local. La ruta del script en la demo es `http://localhost:3001/widget.js`.

### Herramientas del asistente

| Herramienta | Función | Confirmación |
| --- | --- | --- |
| `consultar_pedido(codigo)` | Devuelve estado, cronología e ítems del pedido ficticio | No modifica datos |
| `crear_reclamo(codigo, tipo, descripcion)` | Crea un reclamo y devuelve su código de seguimiento | Sí |
| `derivar_a_humano(motivo)` | Crea un ticket con un resumen de la conversación | Sí |

Los registros de herramientas y trazas aplican ocultamiento de correos y teléfonos. Los pedidos de la demo se consultan por código; no se valida identidad ni propiedad del pedido.

## Datos y aislamiento por negocio

Las migraciones versionadas viven en `db/migrations/`. Las tablas operativas tienen `tenant_id`; el esquema define políticas RLS por membresía y rol `admin` / `agent`. Las consultas de la aplicación también reciben el tenant de la sesión o de la clave del widget.

```mermaid
erDiagram
    tenants ||--o{ tenant_users : miembros
    tenants ||--o{ products : catalogo
    tenants ||--o{ documents : politicas
    documents ||--o{ document_versions : versiones
    document_versions ||--o{ chunks : fragmentos
    tenants ||--o{ orders : pedidos
    orders ||--o{ order_items : articulos
    orders ||--o{ incidents : incidencias
    orders ||--o{ claims : reclamos
    tenants ||--o{ conversations : conversaciones
    conversations ||--o{ messages : mensajes
    conversations ||--o{ query_logs : trazas_RAG
    conversations ||--o{ tool_execution_logs : trazas_herramientas
```

Las migraciones de Supabase/PostgreSQL se ejecutan en orden: esquema, políticas RLS, bucket de Storage y seed. Compose las aplica al inicializar por primera vez el volumen de PostgreSQL. El servicio de IA carga e indexa los documentos y datos de demostración al iniciar.

## Indexación de documentos y RAG

- Solo se aceptan archivos PDF de hasta 10 MB. Se sanea el nombre, se valida el tipo y la firma del archivo y se extrae texto por página.
- El texto se divide en ventanas de aproximadamente 650 tokens estimados, con solapamiento de 90 y un máximo de 800. La estimación local se basa en unidades separadas por espacios.
- Cada fragmento guarda tenant, documento, versión, página, texto, conteo estimado y embedding de 384 dimensiones.
- Al reemplazar un archivo se conserva la versión anterior y se marca la nueva como vigente. El RAG filtra documentos archivados y versiones no vigentes.
- El proveedor de embeddings puede ser local, Gemini u OpenAI. El vector local determinista permite probar la demo sin credenciales.
- La respuesta de políticas incluye citas `Fuente: documento, pág. X`. Si el contexto no supera el umbral, el asistente se abstiene.

## Stack

| Parte | Tecnología |
| --- | --- |
| Admin y tienda | Next.js 15, React 19, TypeScript y Tailwind CSS |
| Widget | JavaScript independiente servido por la API |
| API de aplicación | Node.js 22, Fastify, TypeScript, Zod y PostgreSQL (`pg`) |
| Motor de IA | Python 3.11, FastAPI, Pydantic, psycopg y pgvector |
| Base de datos local | PostgreSQL 16 con pgvector e índice HNSW |
| Servicios opcionales | Supabase Auth y Storage; Gemini, OpenAI u Ollama |
| Ejecución local | Docker Compose |

## Ejecutar localmente

Requisitos: Docker Engine y Docker Compose. En sistemas que usan el comando con guion, reemplaza `docker compose` por `docker-compose`.

```bash
cd Lynx
cp .env.example .env
docker-compose up --build
```

Cuando los servicios estén listos:

- Panel Admin: `http://localhost:3000/`
- Tienda con widget: `http://localhost:3000/tienda`
- Salud de la API: `http://localhost:3001/health`
- Salud del motor de IA: `http://localhost:8000/health`

Para detenerlos sin borrar la base de datos:

```bash
docker-compose down
```

Los archivos PDF locales viven en el volumen `lynx_uploads`; PostgreSQL usa `lynx_pgdata`. Las migraciones automáticas de la imagen oficial de PostgreSQL solo se ejecutan cuando se crea un volumen de datos nuevo.

## Configuración

Edita `.env` antes de iniciar. Las claves quedan fuera de Git mediante `.gitignore`.

| Variable | Uso |
| --- | --- |
| `LLM_PROVIDER` | `demo`, `gemini`, `openai` u `ollama` |
| `LLM_MODEL` / `LLM_API_KEY` | Modelo y credencial del proveedor LLM |
| `EMBEDDING_PROVIDER` | `local`, `gemini` u `openai` |
| `EMBEDDING_MODEL` / `EMBEDDING_API_KEY` | Modelo y credencial de embeddings |
| `RAG_MIN_SCORE` / `RAG_TOP_K` | Umbral y máximo de fragmentos recuperados |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Auth de Supabase cuando `ADMIN_AUTH_MODE=supabase` |
| `SUPABASE_SERVICE_ROLE_KEY` | Storage del lado servidor; nunca exponer al navegador ni subir a Git |
| `ADMIN_AUTH_MODE` | `demo` por defecto o `supabase` si se configuran URL y clave anon |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | PostgreSQL local usado por Compose |
| `DEFAULT_TENANT_ID` | Tenant de demostración seleccionado por defecto |

Compose configura PostgreSQL local como base de datos de la demo. Para apuntar a una base Supabase remota hay que configurar la conexión `DATABASE_URL` de los servicios en `docker-compose.yml`, ejecutar allí las migraciones y configurar Storage/Auth según corresponda.

## Endpoints principales

La referencia y ejemplos están en [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md).

| Ruta | Uso |
| --- | --- |
| `GET /health` | Salud de la API y sus dependencias |
| `GET /widget.js` | Script instalable del widget |
| `GET /api/public/store` | Catálogo y tema público del tenant |
| `GET /api/widget/config` | Configuración pública del widget |
| `POST /api/widget/chat` | Chat del widget |
| `POST /api/widget/chat/stream` | Chat del widget por SSE |
| `POST /api/chat` | Chat del panel Admin |
| `/api/orders`, `/api/incidents`, `/api/claims` | Gestión de pedidos, incidencias y reclamos |
| `/api/documents` | Lectura y gestión de documentos desde Admin |
| `/api/conversations`, `/api/unanswered` | Historial, trazabilidad y consultas sin respuesta |

El motor de IA expone contratos internos en `http://localhost:8000`; no se recomienda exponerlo directamente a Internet.

## Pruebas y evaluación

Instala dependencias en cada paquete para correr las suites fuera de Docker:

```bash
cd ai-service
python3 -m pytest -q

cd ../api
npm ci
npm test
npm run build

cd ../frontend
npm ci
npm run build
```

La evaluación local de 20 preguntas se ejecuta desde la raíz:

```bash
python3 eval/run_eval.py
python3 eval/run_unit_checks.py
```

Resultados del recuperador local al momento de documentar:

| Medida | Resultado |
| --- | ---: |
| Recuperación esperada (17 preguntas respondibles) | 17/17 (100 %) |
| Cita esperada de documento y página | 17/17 (100 %) |
| Rechazo ante preguntas sin fuente (3 casos) | 3/3 (100 %) |

La evaluación comprueba recuperación y construcción de citas con el índice local; no mide la calidad semántica de modelos externos. Las pruebas automatizadas cubren endpoints, fragmentación PDF, herramientas y aislamiento del repositorio en memoria. Para validar RLS y Supabase se necesita una instancia de base de datos configurada.

## Guion de demo (90 segundos)

1. **0–15 s:** abre `/tienda`, muestra el aviso de demostración y pregunta al widget: “¿Cuántos días tengo para devolver unos audífonos?”.
2. **15–35 s:** señala la respuesta con su documento y página citados; enseña el aviso del modo demo si no hay LLM configurado.
3. **35–55 s:** abre Lynx Admin, entra a Documentos y reemplaza la política PDF por otra versión ficticia con un plazo distinto.
4. **55–75 s:** espera a que termine la indexación y confirma que la nueva versión figura como vigente.
5. **75–90 s:** vuelve a preguntar desde la tienda y muestra la respuesta actualizada y su nueva cita.

## Límites y siguientes pasos

- El modo de autenticación predeterminado es `demo`; no usarlo para un despliegue con clientes reales.
- Los datos de pedidos y clientes son ficticios. Consultar por código no demuestra que la persona sea propietaria del pedido.
- En local, RLS está definido en migraciones, pero la conexión de la app usa el rol PostgreSQL configurado en Compose. Para producción se debe usar un rol de aplicación con privilegios mínimos y verificar RLS con ese rol.
- La indexación de PDF es síncrona; una cola de trabajos permitiría procesar documentos grandes y reportar progreso real.
- El escalamiento crea un ticket local de demo; integrar una mesa de ayuda o webhook queda pendiente.
- Faltan pruebas end-to-end con navegador y capturas de la interfaz ejecutándose.
- No subir `.env`, `SUPABASE_SERVICE_ROLE_KEY` ni otras credenciales al repositorio.

## Publicar cambios en GitHub

Para publicar únicamente este README desde tu terminal:

```bash
git add README.md
git commit -m "docs: actualizar README de Lynx"
git push origin HEAD
```

El repositorio local ya tiene el remoto `origin` apuntando a `RV-Leo/Lynx`. También puedo preparar y subir el commit si me lo pides explícitamente; esta actualización no se publica automáticamente.
