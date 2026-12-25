-- =============================================================================
-- Lynx - Migración 004: Seed de demostración — Brava Tech & Hogar (100% ficticio)
-- Crea 1 negocio demo, 8 productos, 12 pedidos con timeline, 6 incidencias y 4 reclamos/tickets.
-- Idempotente. Los documentos base se indexan con: python -m scripts.seed_and_index
-- =============================================================================

INSERT INTO tenants (
    id, slug, name, industry, public_key,
    assistant_name, assistant_tone, welcome_message,
    primary_color, secondary_color, background_color,
    allowed_domains, escalation_threshold, is_demo, active
) VALUES (
    '00000000-0000-4000-8000-000000000001',
    'brava-tech-hogar',
    'Brava Tech & Hogar',
    'Audífonos, accesorios y electrodomésticos pequeños',
    'pk_demo_brava_2026',
    'Brava Asistente',
    'cercano y claro',
    '¡Hola! Soy el asistente virtual de Brava Tech & Hogar (demo). Puedo ayudarte con políticas, cambios, garantías, entregas y el estado de tu pedido.',
    '#0F766E',
    '#F59E0B',
    '#F8FAFC',
    ARRAY['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:3001'],
    0.300,
    TRUE,
    TRUE
)
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    industry = EXCLUDED.industry,
    assistant_name = EXCLUDED.assistant_name,
    assistant_tone = EXCLUDED.assistant_tone,
    welcome_message = EXCLUDED.welcome_message,
    primary_color = EXCLUDED.primary_color,
    secondary_color = EXCLUDED.secondary_color,
    background_color = EXCLUDED.background_color,
    allowed_domains = EXCLUDED.allowed_domains,
    escalation_threshold = EXCLUDED.escalation_threshold;

-- Usuarios demo placeholder (reemplazar user_id con UUIDs reales de Supabase Auth al conectar Auth)
INSERT INTO tenant_users (tenant_id, user_id, email, full_name, role, active) VALUES
    ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000001', 'admin@brava-demo.local', 'Luciana Torres (Admin Demo)', 'admin', TRUE),
    ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000002', 'agente@brava-demo.local', 'Marcos Vega (Agente Demo)', 'agent', TRUE)
ON CONFLICT (tenant_id, email) DO NOTHING;

-- 8 productos ficticios
INSERT INTO products (
    tenant_id, sku, name, category, description, price_pen, badge, accent_color, stock, warranty_label, return_window_days
) VALUES
    ('00000000-0000-4000-8000-000000000001', 'BRV-AUD-01', 'Audífonos Inalámbricos Brava Pulse', 'audio', 'Cancelación activa de ruido, 36 horas de batería y carga rápida USB-C.', 289.00, 'Más vendido', '#0F766E', 24, '12 meses', 10),
    ('00000000-0000-4000-8000-000000000001', 'BRV-PAR-02', 'Parlante Portátil Brava Mini', 'audio', 'Sonido 360°, resistencia IPX6 a salpicaduras y correa de transporte.', 159.00, 'Nuevo', '#0E7490', 18, '12 meses', 10),
    ('00000000-0000-4000-8000-000000000001', 'BRV-CAF-03', 'Cafetera Espresso Compacta', 'electrodomesticos', 'Presión de 15 bares, espumador de leche integrado y depósito extraíble.', 549.00, 'Top hogar', '#B45309', 9, '12 meses', 10),
    ('00000000-0000-4000-8000-000000000001', 'BRV-LIC-04', 'Licuadora Alta Potencia 1200W', 'electrodomesticos', 'Vaso de vidrio templado de 1.8 L con 6 cuchillas de acero inoxidable.', 349.00, NULL, '#0F766E', 14, '12 meses', 10),
    ('00000000-0000-4000-8000-000000000001', 'BRV-HER-05', 'Hervidor Digital Brava Control', 'electrodomesticos', 'Control de temperatura (60°–100°C), apagado automático y base giratoria.', 179.00, NULL, '#0D9488', 20, '12 meses', 10),
    ('00000000-0000-4000-8000-000000000001', 'BRV-CAR-06', 'Cargador Rápido GaN 65W', 'accesorios', 'Tres puertos (2 USB-C + 1 USB-A), tamaño compacto para viaje y oficina.', 119.00, 'Compacto', '#D97706', 45, '90 días', 30),
    ('00000000-0000-4000-8000-000000000001', 'BRV-BAS-07', 'Base de Carga Magnética 3 en 1', 'accesorios', 'Carga simultánea para teléfono, audífonos y reloj con luz tenue nocturna.', 149.00, NULL, '#115E59', 30, '90 días', 30),
    ('00000000-0000-4000-8000-000000000001', 'BRV-LAM-08', 'Lámpara LED de Escritorio Brava', 'hogar', 'Cinco niveles de brillo, temperatura regulable y puerto USB integrado.', 99.00, 'Oferta demo', '#F59E0B', 32, '90 días', 30)
ON CONFLICT (tenant_id, sku) DO UPDATE SET
    name = EXCLUDED.name,
    category = EXCLUDED.category,
    description = EXCLUDED.description,
    price_pen = EXCLUDED.price_pen,
    stock = EXCLUDED.stock;
