-- El descuento adicional (al total de la venta) se reparte entre los productos
-- en proporción a su importe, para que el cuadre por categoría y por socia lo refleje.

alter table venta_detalle add column descuento_general numeric(12,2) not null default 0;

-- Reparte ventas.descuento entre sus líneas y recalcula el monto de venta de cada socia.
create or replace function repartir_descuento_venta(p_venta uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_desc numeric;
  v_base numeric;
  v_dif numeric;
begin
  select coalesce(descuento, 0) into v_desc from ventas where id = p_venta;
  select coalesce(sum(cantidad * precio - descuento), 0) into v_base from venta_detalle where venta_id = p_venta;

  if v_desc > 0 and v_base > 0 then
    update venta_detalle
       set descuento_general = round(least(v_desc, v_base) * (cantidad * precio - descuento) / v_base, 2)
     where venta_id = p_venta;
    -- Centavos que sobran o faltan por redondeo: a la línea de mayor importe.
    select least(v_desc, v_base) - sum(descuento_general) into v_dif from venta_detalle where venta_id = p_venta;
    if v_dif <> 0 then
      update venta_detalle set descuento_general = descuento_general + v_dif
       where id = (select id from venta_detalle where venta_id = p_venta
                   order by cantidad * precio - descuento desc, id limit 1);
    end if;
  else
    update venta_detalle set descuento_general = 0 where venta_id = p_venta;
  end if;

  update venta_detalle_reparto r
     set monto_venta = round((d.cantidad * d.precio - d.descuento - d.descuento_general) * r.porcentaje / 100, 2)
    from venta_detalle d
   where d.id = r.detalle_id and d.venta_id = p_venta;
end $$;

revoke execute on function repartir_descuento_venta(uuid) from public, anon, authenticated;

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

-- Ventas ya registradas con descuento adicional: se reparten también.
do $$
declare v record;
begin
  for v in select id from ventas where descuento > 0 loop
    perform repartir_descuento_venta(v.id);
  end loop;
end $$;

-- Reporte: ventas y ganancia por categoría ya restan su parte del descuento adicional.
create or replace function reporte_periodo(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Santo_Domingo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Santo_Domingo');
  v jsonb;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;

  with det as (
    select d.*, v.tipo_pago
    from venta_detalle d join ventas v on v.id = d.venta_id
    where v.estado = 'completada' and v.fecha >= v_ini and v.fecha < v_fin
  ),
  por_categoria as (
    select c.nombre as categoria, l.nombre as linea,
           sum(d.cantidad) as unidades,
           sum(d.cantidad * d.precio - d.descuento - d.descuento_general) as ventas,
           sum(d.cantidad * d.costo) as costo,
           sum(d.cantidad * d.precio - d.descuento - d.descuento_general - d.cantidad * d.costo) as ganancia
    from det d join categorias c on c.id = d.categoria_id left join lineas l on l.id = d.linea_id
    group by 1, 2
  ),
  por_socia as (
    select s.nombre as socia,
           sum(r.monto_venta) as ventas, sum(r.monto_costo) as costo,
           sum(r.monto_venta - r.monto_costo) as ganancia,
           sum(r.monto_venta) filter (where d.tipo_pago = 'credito') as ventas_credito
    from det d join venta_detalle_reparto r on r.detalle_id = d.id join socias s on s.id = r.socia_id
    group by 1
  ),
  inversion as (
    select s.nombre as socia, sum(cd.cantidad * cd.costo * rp.porcentaje / 100) as inversion
    from compra_detalle cd join compras co on co.id = cd.compra_id
    cross join lateral reparto_producto(cd.producto_id) rp
    join socias s on s.id = rp.socia_id
    where co.estado = 'completada' and co.fecha >= v_ini and co.fecha < v_fin
    group by 1
  ),
  top as (
    select p.nombre, sum(d.cantidad) as unidades, sum(d.cantidad * d.precio - d.descuento - d.descuento_general) as ventas
    from det d join productos p on p.id = d.producto_id group by 1 order by 3 desc limit 10
  ),
  descuentos as (
    select coalesce(sum(descuento), 0) as total from ventas
    where estado = 'completada' and fecha >= v_ini and fecha < v_fin
  )
  select jsonb_build_object(
    'por_categoria', coalesce((select jsonb_agg(to_jsonb(x) order by x.categoria, x.linea) from por_categoria x), '[]'),
    'por_socia', coalesce((select jsonb_agg(jsonb_build_object(
        'socia', s.nombre,
        'ventas', coalesce(ps.ventas, 0), 'costo', coalesce(ps.costo, 0), 'ganancia', coalesce(ps.ganancia, 0),
        'ventas_credito', coalesce(ps.ventas_credito, 0), 'inversion', coalesce(i.inversion, 0)) order by s.nombre)
      from socias s left join por_socia ps on ps.socia = s.nombre left join inversion i on i.socia = s.nombre
      where s.activa), '[]'),
    'top', coalesce((select jsonb_agg(to_jsonb(t)) from top t), '[]'),
    'descuentos_generales', (select total from descuentos),
    'por_cobrar', (select coalesce(sum(greatest(saldo, 0)), 0) from saldos_clientes)
  ) into v;
  return v;
end $$;
