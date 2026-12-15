-- Editar una factura ya generada: quitar o agregar productos, cambiar cantidades, precios,
-- cliente, forma de pago y descuento. La factura conserva su número y su fecha.
--
-- Qué se ajusta al guardar:
--   * Inventario: solo la diferencia de cada producto (si antes eran 3 y ahora 2, entra 1),
--     con un movimiento que dice "Factura #N editada: motivo".
--   * Detalle y reparto por socia: se rehacen con los productos nuevos. Los productos que ya
--     estaban conservan el costo que tenían el día de la venta; los nuevos toman el costo actual.
--   * Reportes, cuentas por cobrar y cuadre de caja leen la factura, así que se actualizan solos.
--     Un cuadre ya cerrado conserva la foto que se guardó al cerrarlo.
--   * Abonos: si la factura ya tiene abonos, debe seguir a crédito, con el mismo cliente, y su
--     total no puede quedar por debajo de lo abonado.
--   * Un crédito, una categoría: una factura a crédito solo puede tener productos de una categoría.
-- Cada edición guarda cómo estaba la factura antes y cómo quedó (tabla ventas_ediciones).

alter table ventas add column if not exists editada_en timestamptz;
-- Sin llave foránea a perfiles: ventas ya tiene una (usuario_id) y otra haría ambiguo perfiles(nombre) en la app.
alter table ventas add column if not exists editada_por uuid;
alter table ventas add column if not exists ediciones int not null default 0;

create table if not exists ventas_ediciones (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas (id) on delete cascade,
  fecha timestamptz not null default now(),
  usuario_id uuid,
  usuario text,             -- nombre de quien editó
  motivo text not null,
  total_antes numeric(12,2) not null,
  total_despues numeric(12,2) not null,
  antes jsonb not null,     -- cliente, forma de pago, descuento y productos antes de editar
  despues jsonb not null
);
create index if not exists ventas_ediciones_venta_idx on ventas_ediciones (venta_id, fecha desc);

alter table ventas_ediciones enable row level security;
drop policy if exists lectura on ventas_ediciones;
create policy lectura on ventas_ediciones for select to authenticated using (es_usuario());

-- Foto de una factura (para el historial de ediciones).
create or replace function foto_venta(p_venta uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cliente_id', v.cliente_id, 'cliente', c.nombre, 'tipo_pago', v.tipo_pago, 'tipo_precio', v.tipo_precio,
    'subtotal', v.subtotal, 'descuento', v.descuento, 'total', v.total,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'producto_id', d.producto_id, 'nombre', p.nombre, 'cantidad', d.cantidad,
        'precio', d.precio, 'descuento', d.descuento) order by p.nombre)
      from venta_detalle d join productos p on p.id = d.producto_id where d.venta_id = v.id), '[]'))
  from ventas v left join clientes c on c.id = v.cliente_id where v.id = p_venta;
$$;
revoke execute on function foto_venta(uuid) from public, anon, authenticated;

create or replace function editar_venta(
  p_venta uuid,
  p_items jsonb,
  p_tipo_pago tipo_pago,
  p_cliente uuid default null,
  p_descuento numeric default 0,
  p_tipo_precio text default 'consumidor',
  p_motivo text default null,
  p_confirmar_sin_existencia boolean default false
) returns ventas
language plpgsql security definer set search_path = public as $$
declare
  v_venta ventas;
  v_cfg configuracion;
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_abonado numeric;
  v_antes jsonb;
  v_total_antes numeric;
  v_item jsonb;
  v_prod productos;
  v_det uuid;
  v_cant numeric;
  v_precio numeric;
  v_desc_linea numeric;
  v_costo numeric;
  v_linea numeric;
  v_linea_itbis numeric;
  v_sub numeric := 0;
  v_itbis numeric := 0;
  v_faltan text := '';
  v_ref text;
  r record;
begin
  if not es_admin() then raise exception 'Solo una administradora puede editar facturas.'; end if;
  if v_motivo = '' then raise exception 'Escribe el motivo del cambio.'; end if;
  if jsonb_array_length(coalesce(p_items, '[]')) = 0 then
    raise exception 'La factura debe tener al menos un producto. Si se devolvió todo, anúlala.';
  end if;

  select * into v_venta from ventas where id = p_venta for update;
  if not found then raise exception 'La factura no existe.'; end if;
  if v_venta.estado <> 'completada' then raise exception 'La factura #% está anulada y no se puede editar.', v_venta.numero; end if;
  if v_venta.saldo_anterior then raise exception 'Un saldo anterior no se edita: quítalo y vuelve a cargarlo.'; end if;
  v_ref := 'Factura #' || v_venta.numero || ' editada: ' || v_motivo;

  if p_tipo_pago = 'credito' and p_cliente is null then raise exception 'Para vender a crédito elige un cliente.'; end if;
  if coalesce(p_tipo_precio, 'consumidor') = 'vendedor' and not exists (
       select 1 from clientes where id = p_cliente and tipo_precio = 'vendedor') then
    raise exception 'El precio de vendedor solo se permite con un cliente registrado como vendedor.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
             where not exists (select 1 from productos p where p.id = (i->>'producto_id')::uuid)) then
    raise exception 'Producto no encontrado';
  end if;
  if p_tipo_pago = 'credito' and (
       select count(distinct p.categoria_id) from jsonb_array_elements(p_items) i
       join productos p on p.id = (i->>'producto_id')::uuid) > 1 then
    raise exception 'Un crédito solo puede tener productos de una categoría. Quita los de otra categoría y véndelos en una factura aparte.';
  end if;

  -- Abonos ya hechos a esta factura.
  select coalesce(sum(monto), 0) into v_abonado from abonos where venta_id = p_venta;
  if v_abonado > 0 then
    if p_tipo_pago <> 'credito' then
      raise exception 'La factura #% ya tiene abonos por %; debe seguir a crédito.', v_venta.numero, to_char(v_abonado, 'FM999,999,990.00');
    end if;
    if p_cliente is distinct from v_venta.cliente_id then
      raise exception 'La factura #% ya tiene abonos de su cliente; no se puede cambiar el cliente.', v_venta.numero;
    end if;
  end if;

  select * into v_cfg from configuracion;

  -- Existencia: lo que ya estaba en la factura cuenta como disponible.
  for r in
    with nuevo as (
      select (i->>'producto_id')::uuid as producto_id, sum((i->>'cantidad')::numeric) as cantidad
      from jsonb_array_elements(p_items) i group by 1),
    viejo as (select producto_id, sum(cantidad) as cantidad from venta_detalle where venta_id = p_venta group by 1)
    select p.nombre, p.existencia + coalesce(v.cantidad, 0) as disponible, n.cantidad
    from nuevo n join productos p on p.id = n.producto_id left join viejo v on v.producto_id = n.producto_id
    where n.cantidad > coalesce(v.cantidad, 0) and n.cantidad > p.existencia + coalesce(v.cantidad, 0)
  loop
    v_faltan := v_faltan || case when v_faltan = '' then '' else '; ' end
      || r.nombre || ' (hay ' || trim(to_char(r.disponible, 'FM999999990.##')) || ', se venden '
      || trim(to_char(r.cantidad, 'FM999999990.##')) || ')';
  end loop;
  if v_faltan <> '' then
    if v_cfg.venta_sin_existencia = 'bloquear' then
      raise exception 'No hay existencia suficiente: %. Ajusta el inventario o registra la compra primero.', v_faltan;
    elsif not coalesce(p_confirmar_sin_existencia, false) then
      raise exception 'No hay existencia suficiente: %. Confirma que quieres vender de todos modos.', v_faltan;
    end if;
  end if;

  v_antes := foto_venta(p_venta);
  v_total_antes := v_venta.total;

  -- Inventario: solo la diferencia por producto.
  for r in
    with nuevo as (
      select (i->>'producto_id')::uuid as producto_id, sum((i->>'cantidad')::numeric) as cantidad
      from jsonb_array_elements(p_items) i group by 1),
    viejo as (select producto_id, sum(cantidad) as cantidad from venta_detalle where venta_id = p_venta group by 1)
    select coalesce(n.producto_id, v.producto_id) as producto_id,
           coalesce(n.cantidad, 0) - coalesce(v.cantidad, 0) as dif
    from nuevo n full join viejo v on v.producto_id = n.producto_id
  loop
    continue when r.dif = 0;
    select * into v_prod from productos where id = r.producto_id for update;
    update productos set existencia = existencia - r.dif where id = r.producto_id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, usuario_id, motivo)
    values (r.producto_id, case when r.dif > 0 then 'venta' else 'anulacion' end::tipo_movimiento, -r.dif, p_venta, auth.uid(),
            v_ref || case when r.dif > 0 and r.dif > v_prod.existencia
                          then ' (vendido sin existencia, había ' || trim(to_char(v_prod.existencia, 'FM999999990.##')) || ')'
                          else '' end);
  end loop;

  -- Costo del día de la venta para los productos que ya estaban.
  create temp table if not exists _costos_venta (producto_id uuid primary key, costo numeric) on commit drop;
  delete from _costos_venta where true;
  insert into _costos_venta select producto_id, max(costo) from venta_detalle where venta_id = p_venta group by 1;

  delete from venta_detalle where venta_id = p_venta;  -- el reparto por socia se borra en cascada

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from productos where id = (v_item->>'producto_id')::uuid;
    v_cant := (v_item->>'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad no válida para %', v_prod.nombre; end if;
    v_precio := coalesce((v_item->>'precio')::numeric, v_prod.precio);
    if v_precio < 0 then raise exception 'Precio no válido para %', v_prod.nombre; end if;
    v_desc_linea := greatest(coalesce((v_item->>'descuento')::numeric, 0), 0);
    v_costo := coalesce((select costo from _costos_venta where producto_id = v_prod.id), v_prod.costo);

    v_linea := v_cant * v_precio - v_desc_linea;
    v_linea_itbis := case when v_cfg.itbis_activo and v_prod.aplica_itbis
                          then round(v_linea * v_cfg.tasa_itbis / 100, 2) else 0 end;

    insert into venta_detalle (venta_id, producto_id, cantidad, precio, costo, descuento, itbis, categoria_id, linea_id)
    values (p_venta, v_prod.id, v_cant, v_precio, v_costo, v_desc_linea, v_linea_itbis, v_prod.categoria_id, v_prod.linea_id)
    returning id into v_det;

    for r in select * from reparto_producto(v_prod.id) loop
      insert into venta_detalle_reparto (detalle_id, socia_id, porcentaje, monto_venta, monto_costo)
      values (v_det, r.socia_id, r.porcentaje,
              round(v_linea * r.porcentaje / 100, 2),
              round(v_cant * v_costo * r.porcentaje / 100, 2));
    end loop;

    v_sub := v_sub + v_linea;
    v_itbis := v_itbis + v_linea_itbis;
  end loop;

  if coalesce(p_descuento, 0) < 0 or coalesce(p_descuento, 0) > v_sub then
    raise exception 'El descuento no puede ser mayor que la venta.';
  end if;

  update ventas set cliente_id = p_cliente, tipo_pago = p_tipo_pago, tipo_precio = coalesce(p_tipo_precio, 'consumidor'),
         subtotal = v_sub, itbis = v_itbis, descuento = coalesce(p_descuento, 0),
         total = v_sub - coalesce(p_descuento, 0) + v_itbis,
         editada_en = now(), editada_por = auth.uid(), ediciones = ediciones + 1
  where id = p_venta returning * into v_venta;

  if v_venta.total < v_abonado then
    raise exception 'El nuevo total (%) queda por debajo de lo ya abonado (%).',
      to_char(v_venta.total, 'FM999,999,990.00'), to_char(v_abonado, 'FM999,999,990.00');
  end if;

  perform repartir_descuento_venta(p_venta);

  insert into ventas_ediciones (venta_id, usuario_id, usuario, motivo, total_antes, total_despues, antes, despues)
  values (p_venta, auth.uid(), (select nombre from perfiles where id = auth.uid()), v_motivo, v_total_antes, v_venta.total, v_antes, foto_venta(p_venta));

  return v_venta;
end $$;

revoke execute on function editar_venta(uuid, jsonb, tipo_pago, uuid, numeric, text, text, boolean) from public, anon;
grant execute on function editar_venta(uuid, jsonb, tipo_pago, uuid, numeric, text, text, boolean) to authenticated;
