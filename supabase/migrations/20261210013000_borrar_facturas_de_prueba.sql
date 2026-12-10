-- Borra las facturas, abonos, ventas en espera y compras de prueba hechas
-- antes de empezar a facturar de verdad (pedido de Angel, 2026-12-10).
-- Solo toca registros creados antes del corte, para no borrar ventas reales
-- que se hagan entre hoy y el momento en que se aplique este cambio.
-- Respaldo previo: mimol-facturacion/respaldos/facturas-prueba-2026-12-10.json
do $$
declare
  corte constant timestamptz := '2026-12-10 01:30:00+00';
begin
  -- 1. Devolver el inventario a como estaba antes de las pruebas
  --    (deshace ventas, anulaciones y compras de prueba).
  update productos p
     set existencia = p.existencia - m.total
    from (select producto_id, sum(cantidad) as total
            from movimientos_inventario
           where fecha <= corte
           group by producto_id) m
   where m.producto_id = p.id;

  delete from movimientos_inventario where fecha <= corte;

  -- 2. Abonos (recibos) de prueba.
  delete from abonos
   where fecha <= corte
      or venta_id in (select id from ventas where fecha <= corte);

  -- 3. Ventas en espera y cotizaciones de prueba.
  delete from ventas_pendientes
   where fecha <= corte
      or venta_id in (select id from ventas where fecha <= corte);

  -- 4. Facturas de prueba (sus líneas y reparto por socia se borran en cascada).
  delete from ventas where fecha <= corte;

  -- 5. Compras de prueba (sus líneas se borran en cascada).
  update compras set reemplazada_por = null
   where reemplazada_por in (select id from compras where fecha <= corte);
  delete from compras where fecha <= corte;

  -- 6. Numeración desde 1, solo si no quedó ninguna factura o recibo.
  if not exists (select 1 from ventas) then
    perform setval('venta_numero_seq', 1, false);
  end if;
  if not exists (select 1 from abonos where recibo is not null) then
    perform setval('recibo_abono_seq', 1, false);
  end if;
  if not exists (select 1 from ventas_pendientes) then
    perform setval('ventas_pendientes_numero_seq', 1, false);
  end if;
end $$;
