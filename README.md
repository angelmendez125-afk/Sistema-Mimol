# Mimol · Sistema de facturación

Aplicación web instalable (computadora y celular) para la tienda **Mimol · Salud Natural y Más**:
caja, inventario, compras, clientes con crédito, comprobantes en PDF para imprimir o compartir por WhatsApp,
y reportes de ganancia por categoría y por socia.

## Pantallas

| Pantalla | Quién | Qué hace |
|---|---|---|
| Caja | Todas | Buscar o escanear productos, cobrar (efectivo, tarjeta, transferencia, crédito), devuelta, imprimir ticket 80 mm, factura PDF, compartir |
| Ventas | Todas | Historial por fechas, reimprimir, compartir; anular (administradora, devuelve el inventario) |
| Clientes | Todas | Registro, saldo, abonos, recordatorio por WhatsApp; editar (administradora) |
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

- `supabase/migrations/`: base de datos, funciones (`registrar_venta`, `registrar_compra`, `anular_venta`, `ajustar_inventario`, `reporte_periodo`) y seguridad por filas.
- `supabase/seed.sql`: socias, categorías, líneas y los 116 productos de los Excel (existencia de criollos en 0: las unidades del Excel eran de ejemplo).
- `supabase/functions/crear-usuario`: crea usuarios desde Ajustes.
- `src/`: aplicación React (Vite).

## Desarrollo

```bash
cp .env.example .env   # poner URL y clave pública del proyecto Supabase
npm install
npm run dev
```
