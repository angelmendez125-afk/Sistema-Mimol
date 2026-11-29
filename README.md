# Mimol · Sistema de facturación

Aplicación web (computadora y celular) para caja, inventario, clientes, crédito y reportes de la tienda Mimol.

## Estado

- `supabase/migrations/0001_esquema_inicial.sql`: base de datos completa (socias, categorías con reparto, líneas, productos, clientes, ventas con reparto de ganancia por socia, abonos, compras, movimientos de inventario, campos para NCF/e-CF, ITBIS configurable, roles administradora/cajera con seguridad por filas).
- `supabase/seed.sql`: Raquel y Ana Pérez, las 4 categorías, líneas Criollos/Extranjeros y los 116 productos de los Excel. La existencia de los criollos queda en 0 porque las unidades del Excel eran de ejemplo.

Probado en PostgreSQL 16: una venta a crédito de moda + criollos reparte la ganancia 50/50 y 100% correctamente, descuenta inventario y el saldo del cliente refleja los abonos.

## Próximo

Interfaz web (React) para caja, inventario, clientes, compras y reportes.
