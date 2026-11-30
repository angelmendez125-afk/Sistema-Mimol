-- El precio de vendedor solo se puede usar si la venta es a un cliente registrado como vendedor.

create or replace function registrar_venta(
  p_items jsonb,
  p_tipo_pago tipo_pago,
  p_cliente uuid default null,
  p_descuento numeric default 0,
  p_notas text default null,
  p_tipo_precio text default 'consumidor'
) returns ventas
language plpgsql security definer set search_path = public as $$
declare
  v_venta ventas;
  v_item jsonb;
  v_prod productos;
  v_det uuid;
  v_cfg configuracion;
  v_sub numeric := 0;
  v_itbis numeric := 0;
  v_linea numeric;
  v_linea_itbis numeric;
  r record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if coalesce(p_tipo_precio, 'consumidor') = 'vendedor' and not exists (
       select 1 from clientes where id = p_cliente and tipo_precio = 'vendedor') then
    raise exception 'El precio de vendedor solo se permite con un cliente registrado como vendedor.';
  end if;
  select * into v_cfg from configuracion;

  insert into ventas (cliente_id, usuario_id, tipo_pago, subtotal, descuento, total, notas, tipo_precio)
  values (p_cliente, auth.uid(), p_tipo_pago, 0, coalesce(p_descuento, 0), 0, p_notas, coalesce(p_tipo_precio, 'consumidor'))
  returning * into v_venta;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from productos where id = (v_item->>'producto_id')::uuid for update;
    if not found then raise exception 'Producto no encontrado'; end if;

    v_linea := (v_item->>'cantidad')::numeric * coalesce((v_item->>'precio')::numeric, v_prod.precio)
               - coalesce((v_item->>'descuento')::numeric, 0);
    v_linea_itbis := case when v_cfg.itbis_activo and v_prod.aplica_itbis
                          then round(v_linea * v_cfg.tasa_itbis / 100, 2) else 0 end;

    insert into venta_detalle (venta_id, producto_id, cantidad, precio, costo, descuento, itbis, categoria_id, linea_id)
    values (v_venta.id, v_prod.id, (v_item->>'cantidad')::numeric,
            coalesce((v_item->>'precio')::numeric, v_prod.precio), v_prod.costo,
            coalesce((v_item->>'descuento')::numeric, 0), v_linea_itbis,
            v_prod.categoria_id, v_prod.linea_id)
    returning id into v_det;

    for r in select * from reparto_producto(v_prod.id) loop
      insert into venta_detalle_reparto (detalle_id, socia_id, porcentaje, monto_venta, monto_costo)
      values (v_det, r.socia_id, r.porcentaje,
              round(v_linea * r.porcentaje / 100, 2),
              round((v_item->>'cantidad')::numeric * v_prod.costo * r.porcentaje / 100, 2));
    end loop;

    update productos set existencia = existencia - (v_item->>'cantidad')::numeric where id = v_prod.id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, usuario_id)
    values (v_prod.id, 'venta', -(v_item->>'cantidad')::numeric, v_venta.id, auth.uid());

    v_sub := v_sub + v_linea;
    v_itbis := v_itbis + v_linea_itbis;
  end loop;

  update ventas set subtotal = v_sub, itbis = v_itbis,
         total = v_sub - coalesce(p_descuento, 0) + v_itbis
  where id = v_venta.id returning * into v_venta;

  perform repartir_descuento_venta(v_venta.id);
  return v_venta;
end $$;
