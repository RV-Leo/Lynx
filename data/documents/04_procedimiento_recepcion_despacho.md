# Procedimiento Interno de Recepción y Despacho (Contenido de Demostración)

> **Aviso de demostración:** Este documento es contenido ficticio creado exclusivamente para el proyecto de portafolio **Lynx**. Describe flujos simulados de almacén con fines de portafolio.

## 1. Recepción y verificación en centro de distribución

Cada lote entrante al centro de distribución ficticio pasa por tres controles antes de habilitarse para despacho:
- **Control documental:** validación de guía de remisión interna y coincidencia de SKU.
- **Control físico:** inspección aleatoria de empaques para detectar humedad, roturas o sellos violados.
- **Registro en sistema:** asignación de ubicación en estantería y actualización de inventario disponible.

## 2. Preparación de pedidos y embalaje (Picking y Packing)

Cuando un pedido ingresa con estado `en_preparacion`:
1. Se asigna una orden de picking por zona de almacén.
2. Los productos frágiles o electrónicos reciben doble protección con material amortiguador y cinta de seguridad.
3. Se imprime la etiqueta con el código `LYX-XXXX` y el distrito de destino antes de pasar a zona de embarque.

## 3. Despacho, seguimiento y manejo de retrasos

Al salir de almacén, el pedido cambia a `en_ruta`. Si una unidad de reparto supera la ventana comprometida por congestión vehicular, ausencia de destinatario o falla mecánica, el operador marca el pedido como `retrasado` y registra una nota operativa.

## 4. Gestión de incidencias operativas

Toda anomalía detectada durante el despacho (dirección incompleta, daño en tránsito o bulto extraviado) genera un registro en la tabla de incidencias con severidad `baja`, `media` o `alta`. Las incidencias de severidad `alta` deben revisarse en menos de 4 horas hábiles por el supervisor de turno.
