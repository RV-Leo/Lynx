# Procedimiento Interno de Recepción y Despacho — Brava Tech & Hogar (Demostración)

> **Aviso de demostración:** Este documento es contenido ficticio creado para **Brava Tech & Hogar** dentro de la plataforma **Lynx**. Describe flujos simulados de almacén.

## 1. Recepción y verificación en centro de distribución

Cada lote entrante de audífonos, accesorios o electrodomésticos pequeños pasa por tres controles antes de habilitarse para despacho:
- **Control documental:** validación de guía de remisión interna y coincidencia de SKU (`BRV-XXX-XX`).
- **Control físico:** inspección aleatoria de empaques para detectar humedad, roturas o sellos violados.
- **Registro en sistema:** asignación de ubicación en estantería y actualización de inventario disponible.

## 2. Preparación de pedidos y embalaje (Picking y Packing)

Cuando un pedido ingresa con estado `en_preparacion`:
1. Se asigna una orden de picking por zona de almacén.
2. Los electrodomésticos pequeños y equipos de audio reciben doble protección con material amortiguador y cinta de seguridad.
3. Se imprime la etiqueta con el código `LYX-XXXX` y el distrito de destino antes de pasar a zona de embarque.

## 3. Despacho, seguimiento y manejo de retrasos

Al salir de almacén, el pedido cambia a `despachado` y luego a `en_ruta`. Si una unidad de reparto supera la ventana comprometida por congestión vehicular, ausencia de destinatario o falla mecánica, el operador marca el pedido como `retrasado` y registra una nota operativa.

## 4. Gestión de incidencias operativas

Toda anomalía detectada durante el despacho (dirección incompleta, daño en tránsito, intento fallido o bulto extraviado) genera un registro en la tabla de incidencias con severidad `baja`, `media` o `alta`. Las incidencias de severidad `alta` deben revisarse en menos de **4 horas hábiles** por el supervisor de turno.
