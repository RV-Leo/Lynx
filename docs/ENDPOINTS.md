# Documentación de Endpoints — Lynx API (`http://localhost:3001`)

## 1. Salud del sistema
`GET /health`

```json
{
  "status": "ok",
  "services": {
    "api": "ok",
    "database": "connected",
    "aiService": "connected"
  },
  "mode": "demo",
  "documentsIndexed": 16
}
```

## 2. Chat conversacional
`POST /api/chat`

**Body:**
```json
{
  "message": "¿Cuántos días tengo para cambiar una prenda?",
  "sessionId": "lynx-sesion-1"
}
```

**Respuesta:**
```json
{
  "sessionId": "lynx-sesion-1",
  "answer": "...",
  "intent": "policies",
  "mode": "demo",
  "sources": [
    {
      "document_slug": "01_cambios_devoluciones_garantias",
      "document_title": "Política de Cambios, Devoluciones y Garantías (Contenido de Demostración)",
      "section_title": "Plazos para cambios y devoluciones",
      "score": 0.72,
      "excerpt": "..."
    }
  ],
  "escalated": false
}
```

## 3. Historial de sesión
`GET /api/conversations/:sessionId`

Devuelve la lista cronológica de mensajes guardados en PostgreSQL para la sesión indicada.

## 4. Consulta de pedido ficticio
`GET /api/orders/:code`

Ejemplo: `GET /api/orders/LYX-1001` (códigos de demostración disponibles: `LYX-1001` a `LYX-1006`).

## 5. Indicadores logísticos de demostración
`GET /api/metrics`

Devuelve el resumen diario más reciente (`pending_orders`, `in_transit_orders`, `delayed_orders`, `delivered_today`, `open_incidents`, `on_time_rate`) y las incidencias recientes.

## 6. Documentos de demostración
- `GET /api/documents`: lista los documentos indexados.
- `GET /api/documents/:slug`: devuelve el contenido completo del documento.

## 7. Escalamiento de demostración
`POST /api/escalations`

```json
{
  "sessionId": "lynx-sesion-1",
  "reason": "Consulta sin respaldo documental suficiente",
  "orderCode": "LYX-1004"
}
```
