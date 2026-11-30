-- Control de ventas sin existencia, ajustes de inventario con motivo e historial.

-- Qué hacer al vender más de lo que hay:
--   'confirmar'   cualquier usuaria puede vender tras confirmarlo en la ventana de cobro (queda registrado)
--   'solo_admin'  solo una administradora puede confirmarlo; la cajera queda bloqueada
--   'bloquear'    nadie puede vender sin existencia
alter table configuracion add column if not exists venta_sin_existencia text not null default 'confirmar'
  check (venta_sin_existencia in ('confirmar', 'solo_admin', 'bloquear'));

-- La firma cambia (nuevo parámetro): se quita la anterior para no dejar dos versiones.
drop function if exists registrar_venta(jsonb, tipo_pago, uuid, numeric, text, text);

create or replace function registrar_venta(
  p_items jsonb,
  p_tipo_pago tipo_pago,
  p_cliente uuid default null,
  p_descuento numeric default 0,
  p_notas text default null,
  p_tipo_precio text default 'consumidor',
  p_confirmar_sin_existencia boolean default false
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
  v_cant numeric;
  v_faltan text := '';
  r record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if coalesce(p_tipo_precio, 'consumidor') = 'vendedor' and not exists (
       select 1 from clientes where id = p_cliente and tipo_precio = 'vendedor') then
    raise exception 'El precio de vendedor solo se permite con un cliente registrado como vendedor.';
  end if;
  select * into v_cfg from configuracion;

  -- Revisar existencia antes de registrar nada (sumando el mismo producto si viene repetido).
  for r in
    select p.nombre, p.existencia, sum((i->>'cantidad')::numeric) as cantidad
    from jsonb_array_elements(p_items) i
    join productos p on p.id = (i->>'producto_id')::uuid
    group by p.id, p.nombre, p.existencia
    having sum((i->>'cantidad')::numeric) > p.existencia
  loop
    v_faltan := v_faltan || case when v_faltan = '' then '' else '; ' end
      || r.nombre || ' (hay ' || trim(to_char(r.existencia, 'FM999999990.##')) || ', se venden '
      || trim(to_char(r.cantidad, 'FM999999990.##')) || ')';
  end loop;
  if v_faltan <> '' then
    if v_cfg.venta_sin_existencia = 'bloquear' then
      raise exception 'No hay existencia suficiente: %. Ajusta el inventario o registra la compra primero.', v_faltan;
    elsif v_cfg.venta_sin_existencia = 'solo_admin' and not es_admin() then
      raise exception 'No hay existencia suficiente: %. Solo una administradora puede facturar esta venta: guárdala en espera (F9).', v_faltan;
    elsif not coalesce(p_confirmar_sin_existencia, false) then
      raise exception 'No hay existencia suficiente: %. Confirma que quieres vender de todos modos.', v_faltan;
    end if;
  end if;

  insert into ventas (cliente_id, usuario_id, tipo_pago, subtotal, descuento, total, notas, tipo_precio)
  values (p_cliente, auth.uid(), p_tipo_pago, 0, coalesce(p_descuento, 0), 0, p_notas, coalesce(p_tipo_precio, 'consumidor'))
  returning * into v_venta;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from productos where id = (v_item->>'producto_id')::uuid for update;
    if not found then raise exception 'Producto no encontrado'; end if;
    v_cant := (v_item->>'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad no válida para %', v_prod.nombre; end if;

    v_linea := v_cant * coalesce((v_item->>'precio')::numeric, v_prod.precio)
               - coalesce((v_item->>'descuento')::numeric, 0);
    v_linea_itbis := case when v_cfg.itbis_activo and v_prod.aplica_itbis
                          then round(v_linea * v_cfg.tasa_itbis / 100, 2) else 0 end;

    insert into venta_detalle (venta_id, producto_id, cantidad, precio, costo, descuento, itbis, categoria_id, linea_id)
    values (v_venta.id, v_prod.id, v_cant,
            coalesce((v_item->>'precio')::numeric, v_prod.precio), v_prod.costo,
            coalesce((v_item->>'descuento')::numeric, 0), v_linea_itbis,
            v_prod.categoria_id, v_prod.linea_id)
    returning id into v_det;

    for r in select * from reparto_producto(v_prod.id) loop
      insert into venta_detalle_reparto (detalle_id, socia_id, porcentaje, monto_venta, monto_costo)
      values (v_det, r.socia_id, r.porcentaje,
              round(v_linea * r.porcentaje / 100, 2),
              round(v_cant * v_prod.costo * r.porcentaje / 100, 2));
    end loop;

    update productos set existencia = existencia - v_cant where id = v_prod.id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, usuario_id, motivo)
    values (v_prod.id, 'venta', -v_cant, v_venta.id, auth.uid(),
            case when v_cant > v_prod.existencia
                 then 'Vendido sin existencia (había ' || trim(to_char(v_prod.existencia, 'FM999999990.##')) || ')' end);

    v_sub := v_sub + v_linea;
    v_itbis := v_itbis + v_linea_itbis;
  end loop;

  update ventas set subtotal = v_sub, itbis = v_itbis,
         total = v_sub - coalesce(p_descuento, 0) + v_itbis
  where id = v_venta.id returning * into v_venta;

  perform repartir_descuento_venta(v_venta.id);
  return v_venta;
end $$;

revoke execute on function registrar_venta(jsonb, tipo_pago, uuid, numeric, text, text, boolean) from public, anon;
grant execute on function registrar_venta(jsonb, tipo_pago, uuid, numeric, text, text, boolean) to authenticated;

-- El ajuste exige motivo.
create or replace function ajustar_inventario(p_producto uuid, p_existencia numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_actual numeric;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del ajuste.'; end if;
  if p_existencia is null then raise exception 'Escribe la nueva existencia.'; end if;
  select existencia into v_actual from productos where id = p_producto for update;
  if v_actual is null then raise exception 'Producto no encontrado'; end if;
  if p_existencia = v_actual then return; end if;
  update productos set existencia = p_existencia where id = p_producto;
  insert into movimientos_inventario (producto_id, tipo, cantidad, motivo, usuario_id)
  values (p_producto, 'ajuste', p_existencia - v_actual, trim(p_motivo), auth.uid());
end $$;

-- Historial de movimientos de un producto (para la ventana de ajuste), con quién lo hizo y la factura.
create or replace function movimientos_producto(p_producto uuid, p_limite int default 30)
returns table (fecha timestamptz, tipo tipo_movimiento, cantidad numeric, motivo text, usuario text, venta_numero bigint)
language sql stable security definer set search_path = public as $$
  select m.fecha, m.tipo, m.cantidad, m.motivo, pf.nombre, v.numero
  from movimientos_inventario m
  left join perfiles pf on pf.id = m.usuario_id
  left join ventas v on v.id = m.referencia_id and m.tipo in ('venta', 'anulacion')
  where m.producto_id = p_producto and es_usuario()
  order by m.fecha desc
  limit greatest(least(coalesce(p_limite, 30), 200), 1);
$$;
revoke execute on function movimientos_producto(uuid, int) from public, anon;
grant execute on function movimientos_producto(uuid, int) to authenticated;
