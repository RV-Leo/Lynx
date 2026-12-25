# Preguntas Frecuentes sobre Entregas — Brava Tech & Hogar (Demostración)

> **Aviso de demostración:** Este documento es contenido ficticio creado para **Brava Tech & Hogar** dentro de la plataforma **Lynx**. No corresponde a operaciones reales.

## 1. Cobertura, distritos y modalidades de entrega

En esta demostración, las entregas a domicilio cubren los siguientes **11 distritos** de Lima Metropolitana y Callao:
Miraflores, San Isidro, San Borja, Santiago de Surco, Magdalena del Mar, Jesús María, Lince, Barranco, La Molina, Los Olivos y Callao.

Modalidades ficticias disponibles:
- **Despacho Estándar:** entrega programada entre **24 y 72 horas hábiles**.
- **Despacho Express:** entrega en el mismo día o al día siguiente para pedidos confirmados antes de las 13:00 horas en distritos habilitados (Miraflores, San Isidro, San Borja, Surco, Jesús María, Lince y Barranco).
- **Retiro en Módulo de Demostración San Isidro:** sin costo adicional, disponible una vez que el estado cambia a `listo_para_retiro`.

## 2. Horarios de reparto y seguimiento

Los repartos se realizan de lunes a sábado entre las **09:00 y las 20:00 horas**. Cuando el pedido pasa al estado `en_ruta`, el sistema registra la ventana estimada de entrega y las notas del transportista.

Para consultar el estado real de un pedido ficticio, el cliente puede ingresar su código (por ejemplo, `LYX-1001`) en el chat o en el buscador de pedidos.

## 3. Qué ocurre si no hay nadie en el domicilio

Si el repartidor no encuentra a una persona mayor de edad para recibir el paquete:
1. Se registra un primer intento fallido y se reprograma automáticamente para el siguiente día hábil.
2. Si ocurre un segundo intento fallido, el pedido queda retenido en el centro de distribución ficticio por **5 días hábiles** para coordinación o retiro presencial.

## 4. Cambio de dirección o reprogramación

Solo se puede solicitar cambio de distrito o reprogramación de fecha mientras el pedido se encuentre en estado `recibido` o `en_preparacion`. Una vez que el pedido pasa a `despachado` o `en_ruta`, la dirección no puede modificarse por seguridad operativa y la consulta debe escalarse a soporte logístico.

## 5. Costo de envío

El despacho estándar es gratuito para compras desde **S/ 250.00**. Para pedidos menores, la tarifa plana ficticia es de **S/ 12.00** en Lima Metropolitana y **S/ 15.00** en Callao. El Despacho Express tiene un recargo de **S/ 18.00**.
