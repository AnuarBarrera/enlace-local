# Enlace Local — Supabase Hackatón 2026

**Compra local. Flete directo. Cobro sin intermediarios.**

Enlace Local conecta a **proveedores mayoristas**, **tienditas** y **transportistas independientes** de una misma ciudad. La tiendita pide, un transportista oferta el flete y el pago llega **directo a la cuenta del proveedor por CoDi**, con QR o notificación push. La plataforma coordina, pero nunca toca el dinero.

🔗 **Demo en vivo:** https://minegocio.anuarbarrera.dev

> Prueba de concepto construida para el **Supabase × Claude Builder Day**.

---

## 🎬 Cómo probar la demo (1 minuto)

1. Abre la demo y presiona **"Probar la demo en vivo"** para entrar como **Marco, comprador de Abarrotes La Esquina**. No hay registro ni contraseña.
2. Elige un producto del catálogo. La **dirección se llena sola con tu ubicación**.
3. Haz el pedido y mira cómo avanza solo:
   - 🤖 **Laura** (proveedora) acepta el pedido y aparta el stock.
   - 🤖 **Juan** (transportista) oferta el flete.
4. Elige la oferta y **paga con CoDi**: QR o notificación push a tu celular.
5. 🤖 Juan recoge, entrega y te pide confirmar. Confirmas y dejas tu reseña.

| Producto | Cobro |
|---|---|
| Caja de cartón 40x30x30 | **Simulado.** QR marcado "SIMULADO — no es CoDi" y botón "Simular pago". |
| Caja muestra (demo en vivo) | **Real con Pey CoDi**, de solo $0.02 MXN (1 centavo de mercancía y 1 de flete). |

---

## ✨ Qué tiene

- **Catálogo con IA:** el proveedor sube la foto de su lista de precios y **Claude Haiku 5.5** la convierte en productos estructurados (nombre, unidad, precio). Una persona revisa y aprueba antes de publicar.
- **Bolsa de fletes:** los transportistas ven solo la **zona aproximada** y ofertan. La dirección exacta solo la ve el transportista asignado.
- **Pagos CoDi sin custodia** con Pey. La demo usa un solo cobro de mercancía y flete al proveedor; el modo de dos cobros (mercancía al proveedor y flete al transportista) se activa con un ajuste.
- **Tiempo real:** el pedido, las ofertas, los pagos y la entrega se actualizan al instante con Supabase Realtime.
- **Piloto automático de demo:** bots que juegan los otros papeles para que un solo visitante vea el flujo completo.
- **Dirección automática** con la Geolocation API del navegador y OpenStreetMap.

---

## 🏗️ Arquitectura

```
React 19 + Vite (SPA)
   │  supabase-js (llave publicable)
   ▼
Supabase
 ├─ Auth ............ sesiones por pestaña, usuarios demo
 ├─ Postgres + RLS .. todo cerrado por defecto; cambios de estado solo por RPC SECURITY DEFINER
 ├─ Realtime ........ orders, deliveries, delivery_offers, payment_requests
 ├─ Storage ......... bucket privado catalog-imports (fotos de listas)
 └─ Edge Functions (Deno)
     ├─ payments ...... crea cobros (QR / push), concilia, pago simulado
     ├─ pey-webhook ... recibe pagos de Pey (firma Standard Webhooks, idempotente)
     └─ import-catalog  foto → Claude Haiku 5.5 → productos (salida estructurada)
          │                         │
          ▼                         ▼
      Pey API (CoDi)          Claude API
```

### Flujo del pedido

`requested → accepted → awaiting_payment → ready_for_pickup → in_transit → delivery_pending_confirmation → completed`

La recogida **no se libera** hasta que todos los cobros del pedido están conciliados como pagados.

---

## 🔒 Seguridad por diseño

- **RLS en todas las tablas.** Cada participante ve solo lo suyo. El transportista no ve el pedido ni la dirección antes de ser asignado.
- **Sin escrituras directas desde el cliente:** toda transición pasa por funciones `SECURITY DEFINER` con `search_path` vacío, que validan quién llama y en qué estado está el pedido.
- **El precio se congela en el servidor** al crear el pedido; el cliente no lo puede alterar.
- **Pagos solo desde el servidor:** el navegador no puede marcar un pago como hecho ni leer transacciones. Cada pago se concilia por monto, cuenta y vencimiento, y lo dudoso queda en revisión manual.
- **Webhooks verificados** con firma Standard Webhooks e idempotencia por `webhook-id`.
- **Sin custodia de fondos:** cada cobro va directo a la cuenta CoDi del beneficiario.
- **Secretos** solo en Supabase secrets y `.env.local` (ignorado por git). Nunca usan el prefijo `VITE_` ni viven en el repo.
- **Pagos reales** solo con autorización explícita (`PAYMENTS_MODE=live`) y solo para productos marcados `live_payments`. Los bots nunca pagan cobros reales.

---

## 🧰 Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19, Vite, TypeScript, React Router |
| Backend | Supabase (Postgres, RLS, Auth, Realtime, Storage, Edge Functions) |
| IA | Claude Haiku 5.5 (`claude-haiku-5-5`) con salidas estructuradas |
| Pagos | Pey API, CoDi QR y CoDi push |
| Pruebas | Vitest, pruebas de punta a punta contra el proyecto remoto |

---

## 🚀 Correr localmente

```bash
npm install
cp .env.example .env.local   # llena tus llaves (nunca las subas)
npm run dev                  # http://localhost:6917
```

Variables (ver `.env.example`):

| Variable | Dónde | Uso |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | cliente | conexión pública a Supabase |
| `VITE_DEMO_PASSWORD` | cliente | entrada en un clic a usuarios demo (solo demo) |
| `SUPABASE_SECRET_KEY` | scripts | seed y pruebas |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Edge Functions | importación de catálogo |
| `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` | Edge Functions | cobros CoDi y webhook |
| `PAYMENTS_MODE` | Edge Functions | `mock` (por defecto) o `live` |

### Desplegar en tu proyecto Supabase

```bash
bash scripts/deploy-remote.sh   # migraciones, secretos, funciones, auth y seed
npm run seed                    # usuarios y productos demo (--live para la cuenta CoDi real)
```

Para cambiar entre uno y dos cobros:

```sql
update public.app_settings set value = 'split' where key = 'payment_mode';  -- o 'single'
```

---

## ✅ Pruebas

```bash
npm run lint && npm run build
npm test                          # unitarias (adaptador Pey, webhook, esquemas)
npx tsx scripts/smoke-e2e.ts       # E2E con 3 sesiones contra Supabase (pagos simulados)
npx tsx scripts/smoke-autopilot.ts # flujo completo con bots
```

La prueba E2E verifica, entre otras cosas:
- que el precio se congela en el servidor y que no se puede aceptar dos veces la misma oferta;
- que la dirección permanece oculta hasta la asignación y que la recogida queda bloqueada antes del pago;
- que el cliente no puede registrar pagos ni leer transacciones, y que no hay reseñas duplicadas.

---

## ⚠️ Limitaciones (prueba de concepto)

- Pey no tiene sandbox, así que los cobros reales se limitan a montos de centavos y a la cuenta del operador.
- En modo de un solo cobro, el proveedor liquida el flete con el transportista por fuera de la plataforma.
- Los usuarios y la contraseña demo son públicos a propósito: no usar en producción.

---

Hecho con 💚 para el Supabase Hackatón 2026.
