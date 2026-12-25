"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import {
  Headphones,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  ArrowLeft,
  CheckCircle2,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const DEMO_WIDGET_KEY = process.env.NEXT_PUBLIC_DEMO_WIDGET_KEY ?? "pk_demo_brava_2026";

interface StoreProduct {
  sku: string;
  name: string;
  category: string;
  description: string;
  price_pen: number;
  badge: string | null;
  accent_color: string;
  stock: number;
  warranty_label: string;
  return_window_days: number;
}

const FALLBACK_PRODUCTS: StoreProduct[] = [
  {
    sku: "BRV-AUD-01",
    name: "Audífonos Inalámbricos Brava Pulse",
    category: "audio",
    description: "Cancelación activa de ruido, 36 horas de batería y carga rápida USB-C.",
    price_pen: 289,
    badge: "Más vendido",
    accent_color: "#0F766E",
    stock: 24,
    warranty_label: "12 meses",
    return_window_days: 10,
  },
  {
    sku: "BRV-PAR-02",
    name: "Parlante Portátil Brava Mini",
    category: "audio",
    description: "Sonido 360°, resistencia IPX6 a salpicaduras y correa de transporte.",
    price_pen: 159,
    badge: "Nuevo",
    accent_color: "#0E7490",
    stock: 18,
    warranty_label: "12 meses",
    return_window_days: 10,
  },
  {
    sku: "BRV-CAF-03",
    name: "Cafetera Espresso Compacta",
    category: "electrodomesticos",
    description: "Presión de 15 bares, espumador de leche integrado y depósito extraíble.",
    price_pen: 549,
    badge: "Top hogar",
    accent_color: "#B45309",
    stock: 9,
    warranty_label: "12 meses",
    return_window_days: 10,
  },
  {
    sku: "BRV-LIC-04",
    name: "Licuadora Alta Potencia 1200W",
    category: "electrodomesticos",
    description: "Vaso de vidrio templado de 1.8 L con 6 cuchillas de acero inoxidable.",
    price_pen: 349,
    badge: null,
    accent_color: "#0F766E",
    stock: 14,
    warranty_label: "12 meses",
    return_window_days: 10,
  },
  {
    sku: "BRV-HER-05",
    name: "Hervidor Digital Brava Control",
    category: "electrodomesticos",
    description: "Control de temperatura (60°–100°C), apagado automático y base giratoria.",
    price_pen: 179,
    badge: null,
    accent_color: "#0D9488",
    stock: 20,
    warranty_label: "12 meses",
    return_window_days: 10,
  },
  {
    sku: "BRV-CAR-06",
    name: "Cargador Rápido GaN 65W",
    category: "accesorios",
    description: "Tres puertos (2 USB-C + 1 USB-A), tamaño compacto para viaje y oficina.",
    price_pen: 119,
    badge: "Compacto",
    accent_color: "#D97706",
    stock: 45,
    warranty_label: "90 días",
    return_window_days: 30,
  },
  {
    sku: "BRV-BAS-07",
    name: "Base de Carga Magnética 3 en 1",
    category: "accesorios",
    description: "Carga simultánea para teléfono, audífonos y reloj con luz tenue nocturna.",
    price_pen: 149,
    badge: null,
    accent_color: "#115E59",
    stock: 30,
    warranty_label: "90 días",
    return_window_days: 30,
  },
  {
    sku: "BRV-LAM-08",
    name: "Lámpara LED de Escritorio Brava",
    category: "hogar",
    description: "Cinco niveles de brillo, temperatura regulable y puerto USB integrado.",
    price_pen: 99,
    badge: "Oferta demo",
    accent_color: "#F59E0B",
    stock: 32,
    warranty_label: "90 días",
    return_window_days: 30,
  },
];

const DISTRICTS = [
  "Miraflores", "San Isidro", "San Borja", "Santiago de Surco",
  "Magdalena del Mar", "Jesús María", "Lince", "Barranco",
  "La Molina", "Los Olivos", "Callao",
];

export default function TiendaDemoPage() {
  const [products, setProducts] = useState<StoreProduct[]>(FALLBACK_PRODUCTS);
  const [category, setCategory] = useState<string>("todos");

  useEffect(() => {
    fetch(`${API_BASE}/api/public/store?key=${encodeURIComponent(DEMO_WIDGET_KEY)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.products?.length) setProducts(data.products);
      })
      .catch(() => {
        // Mantiene catálogo ficticio local si la API está apagada
      });
  }, []);

  const visible = category === "todos" ? products : products.filter((p) => p.category === category);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Aviso visible obligatorio de demostración */}
      <div className="bg-[#F59E0B] px-4 py-2 text-center text-xs font-semibold text-slate-950">
        TIENDA DE DEMOSTRACIÓN — Brava Tech &amp; Hogar es un comercio 100% ficticio con datos simulados. El chat flotante utiliza el widget real de Lynx.
      </div>

      {/* Header de la tienda */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-sm">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                Brava Tech &amp; Hogar
              </h1>
              <p className="text-[11px] text-slate-500">
                Audio, accesorios y electrodomésticos pequeños · Demo
              </p>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Ir a Lynx Admin
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F766E] via-[#115E59] to-[#0D9488] p-8 text-white shadow-xl sm:p-10">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F59E0B] px-3 py-1 text-xs font-bold text-slate-950">
              <Sparkles className="h-3.5 w-3.5" />
              Prueba el asistente en la esquina inferior derecha
            </span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
              Tecnología práctica para tu día a día
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-teal-50 sm:text-base">
              Catálogo ficticio para demostrar la plataforma Lynx de atención al cliente con IA.
              Pregunta al widget por <strong>devoluciones</strong>, <strong>garantías</strong>,{" "}
              <strong>entregas</strong> o tu pedido de prueba{" "}
              <code className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-xs">LYX-1001</code>.
            </p>
            <div className="mt-6 flex flex-wrap gap-3 text-xs font-medium text-teal-50">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5">
                <Truck className="h-4 w-4 text-[#FCD34D]" />
                Envío gratis desde S/ 250
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5">
                <ShieldCheck className="h-4 w-4 text-[#FCD34D]" />
                Garantía hasta 12 meses
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#FCD34D]" />
                Cambios hasta 30 días
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Catálogo de 8 productos */}
      <section className="mx-auto max-w-6xl px-4 pb-12">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold text-slate-900">Catálogo de Demostración</h3>
            <p className="text-xs text-slate-500">8 productos ficticios con políticas por categoría</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "todos", label: "Todos" },
              { id: "audio", label: "Audio" },
              { id: "electrodomesticos", label: "Electrodomésticos" },
              { id: "accesorios", label: "Accesorios" },
              { id: "hogar", label: "Hogar" },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  category === cat.id
                    ? "bg-[#0F766E] text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-[#0F766E]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {visible.map((p) => (
            <article
              key={p.sku}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div
                className="relative flex h-36 items-center justify-center p-4"
                style={{ background: `linear-gradient(135deg, ${p.accent_color}1A, ${p.accent_color}38)` }}
              >
                {p.badge && (
                  <span className="absolute left-3 top-3 rounded-full bg-[#F59E0B] px-2.5 py-0.5 text-[10px] font-bold text-slate-950">
                    {p.badge}
                  </span>
                )}
                <ShoppingBag className="h-12 w-12" style={{ color: p.accent_color }} />
              </div>
              <div className="flex flex-1 flex-col p-4">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {p.category} · {p.sku}
                </span>
                <h4 className="mt-1 text-sm font-bold text-slate-900">{p.name}</h4>
                <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-600">
                  {p.description}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-slate-500">
                  <span className="rounded bg-slate-100 px-2 py-0.5">Garantía: {p.warranty_label}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5">Devolución: {p.return_window_days}d</span>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-lg font-extrabold text-[#0F766E]">
                    S/ {p.price_pen.toFixed(2)}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    Stock demo: {p.stock}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Políticas y distritos */}
      <section className="border-t border-slate-200 bg-white py-10">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5">
            <h4 className="text-sm font-bold text-slate-900">Políticas base (Demo)</h4>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li>• <strong>Cambios:</strong> hasta 30 días calendario sin uso y con empaque original.</li>
              <li>• <strong>Devolución tecnología/audio/electrodomésticos:</strong> 10 días calendario.</li>
              <li>• <strong>Devolución accesorios y hogar:</strong> 30 días calendario.</li>
              <li>• <strong>Garantía:</strong> 12 meses (tech/electrodomésticos) y 90 días (accesorios).</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5">
            <h4 className="text-sm font-bold text-slate-900">Distritos de entrega cubiertos</h4>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {DISTRICTS.map((d) => (
                <span
                  key={d}
                  className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-[#0F766E]"
                >
                  {d}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-slate-900 py-5 text-center text-xs text-slate-300">
        Brava Tech &amp; Hogar — Sitio ficticio de demostración potenciado por <strong>Lynx</strong>.
      </footer>

      {/* Script independiente del Widget embebible Lynx */}
      <Script
        src="/widget.js"
        data-key={DEMO_WIDGET_KEY}
        data-api={API_BASE}
        strategy="afterInteractive"
      />
    </div>
  );
}
