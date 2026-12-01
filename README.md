# Mimol · Sistema de facturación

Aplicación web instalable (computadora y celular) para la tienda **Mimol · Salud Natural y Más**:
caja, inventario, compras, clientes con crédito, comprobantes en PDF para imprimir o compartir por WhatsApp,
y reportes de ganancia por categoría y por socia.

## Pantallas

| Pantalla | Quién | Qué hace |
|---|---|---|
| Caja | Todas | Buscar o escanear productos, cobrar (efectivo, tarjeta, transferencia, crédito), devuelta, imprimir ticket 80 mm, factura PDF, compartir |
| Ventas | Todas | Historial por fechas, reimprimir, compartir; anular (administradora, devuelve el inventario) |
| Clientes | Todas | Registro, saldo y compras; editar (administradora) |
| Por cobrar | Todas | Clientes con balance y antigüedad, abonos a una o varias facturas con recibo 80 mm, historial de pagos, estado de cuenta (carta y 80 mm) para imprimir o compartir, recordatorio por WhatsApp |
| Cuadre de caja | Todas | Abrir turno con fondo inicial, entradas y salidas de efectivo, cierre contando billetes y monedas: compara con ventas de contado y abonos en efectivo y muestra sobrante o faltante; corte parcial y reporte 80 mm; historial de cierres |
| Inventario | Todas | Existencias y alertas de mínimo; crear, editar y ajustar (administradora) |
| Compras | Administradora | Entrada de mercancía: suma existencia, actualiza costo y registra la inversión por socia |
| Reportes | Administradora | Ventas, costo y ganancia por categoría y línea; cuadre entre socias; más vendidos; por cobrar |
| Ajustes | Administradora | Datos del negocio, ITBIS, usuarios y roles, nuevas categorías con su reparto |

## Reglas del negocio

- Moda: sociedad 50/50 (ganancia e inversión). Belleza y limpieza: Raquel. Suplementos naturales (criollos y extranjeros): Ana Pérez.
- Cada venta guarda precio, costo y reparto del momento, así los reportes no cambian si luego se edita un producto.
- ITBIS desactivado hasta el registro en la DGII; las ventas ya tienen campos para NCF y e-CF.
- El primer usuario que se registra queda como administradora; los demás se crean desde Ajustes.

## Estructura

- `supabase/migrations/`: base de datos, funciones (`registrar_venta`, `registrar_compra`, `anular_compra`, `corregir_compra`, `anular_venta`, `registrar_abono`, `abrir_turno_caja`, `movimiento_caja`, `cerrar_turno_caja`, `ajustar_inventario`, `reporte_periodo`) y seguridad por filas.
- `supabase/seed.sql`: socias, categorías, líneas y los 116 productos de los Excel (existencia de criollos en 0: las unidades del Excel eran de ejemplo).
- `supabase/functions/crear-usuario`: crea usuarios desde Ajustes.
- `src/`: aplicación React (Vite). `src/excelProductos.js`: plantilla de Excel para cargar productos.

## Desarrollo

```bash
cp .env.example .env   # poner URL y clave pública del proyecto Supabase
npm install
npm run dev
```

## Publicación

Cada merge a `main` ejecuta `.github/workflows/publicar.yml`:

1. Aplica en Supabase las migraciones nuevas de `supabase/migrations/` (`supabase db push`). Necesita el secreto de GitHub `SUPABASE_DB_URL`: la cadena de conexión "Session pooler" del proyecto (Supabase > Connect), con la contraseña de la base de datos.
2. Si la base de datos quedó al día, publica la app en GitHub Pages.

Las migraciones nuevas se nombran `AAAAMMDDHHMMSS_descripcion.sql`.
